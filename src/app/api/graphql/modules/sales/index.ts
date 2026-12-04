import bcrypt from 'bcryptjs';
import { prisma } from '../common/prisma';
import { sanitizePagination, buildPaginationInfo, parseMoney } from '../common/utils';
import { linePieces, stockLevelsFromLines } from '@/lib/sales/orderPieces';
import { calculateOrderItemPromotion } from '@/utils/promotionUtils';

// Helper to safely access sales models with runtime validation
const getSalesAgentModel = () => {
  const model = (prisma as unknown as Record<string, unknown>).salesAgent;
  if (!model || typeof model !== 'object' || !('findMany' in model)) {
    throw new Error('SalesAgent model not found on Prisma client. Please run: npx prisma generate and restart the server.');
  }
  return model as {
    findMany: (args: unknown) => Promise<SalesAgentModel[]>;
    findFirst: (args: unknown) => Promise<SalesAgentModel | null>;
    findUnique: (args: unknown) => Promise<SalesAgentModel | null>;
    create: (args: unknown) => Promise<SalesAgentModel>;
    update: (args: unknown) => Promise<SalesAgentModel>;
    updateMany: (args: unknown) => Promise<{ count: number }>;
    delete: (args: unknown) => Promise<SalesAgentModel>;
    count: (args: unknown) => Promise<number>;
  };
};

const getSalesTeamModel = () => {
  const model = (prisma as unknown as Record<string, unknown>).salesTeam;
  if (!model || typeof model !== 'object' || !('findMany' in model)) {
    throw new Error('SalesTeam model not found on Prisma client. Please run: npx prisma generate and restart the server.');
  }
  return model as {
    findMany: (args: unknown) => Promise<SalesTeamModel[]>;
    findFirst: (args: unknown) => Promise<SalesTeamModel | null>;
    findUnique: (args: unknown) => Promise<SalesTeamModel | null>;
    create: (args: unknown) => Promise<SalesTeamModel>;
    update: (args: unknown) => Promise<SalesTeamModel>;
    delete: (args: unknown) => Promise<SalesTeamModel>;
    count: (args: unknown) => Promise<number>;
  };
};

const getFieldReportModel = (tx?: unknown) => {
  const client = (tx || prisma) as unknown as Record<string, unknown>;
  const model = client.fieldReport;
  if (!model || typeof model !== 'object' || !('createMany' in model)) {
    throw new Error('FieldReport model not found. Please run: npx prisma generate and restart the server.');
  }
  return model as {
    createMany: (args: unknown) => Promise<{ count: number }>;
    deleteMany: (args: unknown) => Promise<{ count: number }>;
  };
};

const getSalesTargetModel = (tx?: unknown) => {
  const client = (tx || prisma) as unknown as Record<string, unknown>;
  const model = client.salesTarget;
  if (!model || typeof model !== 'object' || !('createMany' in model)) {
    throw new Error('SalesTarget model not found. Please run: npx prisma generate and restart the server.');
  }
  return model as {
    createMany: (args: unknown) => Promise<{ count: number }>;
    deleteMany: (args: unknown) => Promise<{ count: number }>;
  };
};

const getFavoriteProductModel = (tx?: unknown) => {
  const client = (tx || prisma) as unknown as Record<string, unknown>;
  const model = client.favoriteProduct;
  if (!model || typeof model !== 'object' || !('createMany' in model)) {
    throw new Error('FavoriteProduct model not found. Please run: npx prisma generate and restart the server.');
  }
  return model as {
    createMany: (args: unknown) => Promise<{ count: number }>;
    deleteMany: (args: unknown) => Promise<{ count: number }>;
  };
};

/** Replace this agent's buyer links. Other agents keep their own links to the same buyers. */
async function assignBuyersToAgent(
  tx: unknown,
  userId: number,
  salesAgentId: string,
  buyerIds: string[],
) {
  const client = tx as {
    buyer?: {
      findMany: (args: unknown) => Promise<Array<{ buyerId: string }>>;
    };
    salesAgentClient?: {
      deleteMany: (args: unknown) => Promise<{ count: number }>;
      findMany: (args: unknown) => Promise<Array<{ buyerId: string }>>;
      createMany: (args: unknown) => Promise<{ count: number }>;
    };
  };
  if (!client.buyer || !client.salesAgentClient) {
    throw new Error('Sales agent client assignment is not available. Please run: npx prisma generate and restart the server.');
  }

  const uniqueIds = [...new Set(buyerIds.map((id) => id.trim()).filter(Boolean))];

  if (uniqueIds.length > 0) {
    const found = await client.buyer.findMany({
      where: { userId, buyerId: { in: uniqueIds } },
      select: { buyerId: true },
    });
    if (found.length !== uniqueIds.length) {
      throw new Error('One or more clients are invalid or do not belong to you');
    }
  }

  await client.salesAgentClient.deleteMany({
    where: {
      salesAgentId,
      ...(uniqueIds.length > 0 ? { buyerId: { notIn: uniqueIds } } : {}),
    },
  });

  if (uniqueIds.length === 0) return;

  const existing = await client.salesAgentClient.findMany({
    where: { salesAgentId, buyerId: { in: uniqueIds } },
    select: { buyerId: true },
  });
  const alreadyLinked = new Set(existing.map((row) => row.buyerId));
  const toCreate = uniqueIds.filter((buyerId) => !alreadyLinked.has(buyerId));
  if (toCreate.length === 0) return;

  await client.salesAgentClient.createMany({
    data: toCreate.map((buyerId) => ({ salesAgentId, buyerId })),
    skipDuplicates: true,
  });
}

function validateSalesAgentPassword(password: string): void {
  if (password.length < 8) throw new Error('Sales agent password must be at least 8 characters long.');
  if (password.length > 128) throw new Error('Sales agent password is too long (max 128 characters).');
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSpecial = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password);
  if (!hasUpper || !hasLower || !hasNumber || !hasSpecial) {
    throw new Error(
      'Sales agent password must include at least one uppercase letter, one lowercase letter, one digit, and one special character.',
    );
  }
}

function parseVariantOptionIds(val: unknown): number[] {
  if (Array.isArray(val)) {
    return val.filter((x): x is number => typeof x === 'number');
  }
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val) as unknown;
      return parseVariantOptionIds(parsed);
    } catch {
      return [];
    }
  }
  return [];
}

const salesAgentRelationInclude = {
  team: true,
  teamMemberships: {
    include: {
      team: {
        select: { id: true, name: true },
      },
    },
  },
  fieldReports: true,
  salesTargets: true,
  clientAssignments: {
    include: {
      buyer: {
        select: {
          buyerId: true,
          storeName: true,
          owner: true,
          address: true,
          avatar: true,
        },
      },
    },
  },
  favoriteProducts: {
    include: {
      product: {
        include: {
          variantOptions: true,
        },
      },
    },
  },
};

// ============================================================================ //
// TYPE DEFS
// ============================================================================ //

export const salesTypeDefs = /* GraphQL */ `
  type FavoriteProduct {
    productId: String!
    productDbId: Int!
    name: String!
    productType: String!
    brand: String
    images: [String!]
    sellingPrice: Float
    variantScope: String!
    variantOptionIds: [Int!]!
  }

  """Buyer assigned to a sales agent. The same buyer can be assigned to several agents."""
  type SalesAgentClient {
    buyerId: String!
    storeName: String!
    owner: String!
    address: String!
    avatar: String
  }

  type SalesAgentStockLevel {
    packageType: String!
    packageQuantity: Int!
    piecesPerPackage: Int!
    pieces: Int!
  }

  type SalesAgentOrderLine {
    id: Int!
    productName: String!
    productSku: String
    variantName: String
    image: String
    packageType: String!
    packageQuantity: Int!
    piecesPerPackage: Int!
    pieces: Int!
    freePieces: Int!
    subtotal: Float!
  }

  type SalesAgentOrder {
    orderId: String!
    buyerId: String
    storeName: String!
    orderStatus: String!
    orderDate: String!
    totalAmount: Float!
    unitsSold: Int!
    itemCount: Int!
    stockLevels: [SalesAgentStockLevel!]!
    lines: [SalesAgentOrderLine!]!
  }

  type SalesAgentOrderConnection {
    nodes: [SalesAgentOrder!]!
    pagination: PaginationInfo!
  }

  type FieldReport {
    id: String!
    date: String!
    location: String
    startTime: String
    endTime: String
    activities: JSONObject
    notes: String
    createdAt: String!
    updatedAt: String!
  }

  type SalesTarget {
    id: String!
    period: String!
    goal: Float!
    achieved: Float!
    unitsSold: Int!
    createdAt: String!
    updatedAt: String!
  }

  type SalesAgent {
    id: String!
    name: String!
    email: String
    phone: String
    role: String
    username: String
    hasPassword: Boolean!
    status: String!
    avatar: String
    territory: String
    bio: String
    sex: String
    teamId: String
    teamName: String
    userId: Int
    favoriteProducts: [FavoriteProduct!]!
    assignedClients: [SalesAgentClient!]!
    assignedClientCount: Int!
    fieldReports: [FieldReport!]!
    salesTargets: [SalesTarget!]!
    createdAt: String!
    updatedAt: String!
  }

  type SalesTeam {
    id: String!
    name: String!
    memberIds: [String!]!
    members: [SalesAgent!]!
    userId: Int
    createdAt: String!
    updatedAt: String!
  }

  type SalesAgentConnection {
    nodes: [SalesAgent!]!
    pagination: PaginationInfo!
  }

  type SalesTeamConnection {
    nodes: [SalesTeam!]!
    pagination: PaginationInfo!
  }

  input FieldReportInput {
    id: String
    date: String!
    location: String
    startTime: String
    endTime: String
    activities: JSONObject
    notes: String
  }

  input SalesTargetInput {
    id: String
    period: String!
    goal: Float!
    achieved: Float
    unitsSold: Int
  }

  input SalesAgentProductAssignmentInput {
    productDbId: Int!
    productId: String!
    variantScope: String!
    variantOptionIds: [Int!]!
  }

  input CreateSalesAgentInput {
    name: String!
    username: String!
    password: String!
    email: String
    phone: String
    role: String
    status: String
    avatar: String
    territory: String
    bio: String
    sex: String
    teamId: String
    productAssignments: [SalesAgentProductAssignmentInput!]
    assignedBuyerIds: [String!]
    fieldReports: [FieldReportInput!]
    salesTargets: [SalesTargetInput!]
  }

  input UpdateSalesAgentInput {
    id: String!
    name: String
    username: String
    password: String
    email: String
    phone: String
    role: String
    status: String
    avatar: String
    territory: String
    bio: String
    sex: String
    teamId: String
    productAssignments: [SalesAgentProductAssignmentInput!]
    assignedBuyerIds: [String!]
    fieldReports: [FieldReportInput!]
    salesTargets: [SalesTargetInput!]
  }

  input CreateSalesTeamInput {
    name: String!
    memberIds: [String!]!
  }

  input UpdateSalesTeamInput {
    id: String!
    name: String
    memberIds: [String!]
  }

  type DeleteSalesAgentResult {
    success: Boolean!
    deleted: SalesAgent
  }

  type DeleteSalesTeamResult {
    success: Boolean!
    deleted: SalesTeam
  }

  extend type Query {
    salesAgents(
      userId: Int!
      page: Int = 1
      limit: Int = 50
      search: String
      role: String
      status: String
      teamId: String
    ): SalesAgentConnection!

    salesAgent(userId: Int!, id: String!): SalesAgent

    salesAgentOrders(
      userId: Int!
      agentId: String!
      page: Int = 1
      limit: Int = 10
    ): SalesAgentOrderConnection!

    salesTeams(
      userId: Int!
      page: Int = 1
      limit: Int = 50
      search: String
    ): SalesTeamConnection!

    salesTeam(userId: Int!, id: String!): SalesTeam
  }

  extend type Mutation {
    createSalesAgent(
      userId: Int!
      input: CreateSalesAgentInput!
    ): SalesAgent!

    updateSalesAgent(
      userId: Int!
      input: UpdateSalesAgentInput!
    ): SalesAgent!

    deleteSalesAgent(
      userId: Int!
      id: String!
    ): DeleteSalesAgentResult!

    createSalesTeam(
      userId: Int!
      input: CreateSalesTeamInput!
    ): SalesTeam!

    updateSalesTeam(
      userId: Int!
      input: UpdateSalesTeamInput!
    ): SalesTeam!

    deleteSalesTeam(
      userId: Int!
      id: String!
    ): DeleteSalesTeamResult!
  }
`;

// ============================================================================ //
// HELPER FUNCTIONS
// ============================================================================ //

// Type definitions for Prisma models
// These will be properly typed once Prisma generates the types
type SalesAgentModel = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: string | null;
  username: string | null;
  passwordHash: string | null;
  status: string;
  avatar: string | null;
  territory: string | null;
  teamId: string | null;
  userId: number | null;
  createdAt: Date;
  updatedAt: Date;
  team: {
    id: string;
    name: string;
  } | null;
  teamMemberships?: Array<{
    team: {
      id: string;
      name: string;
    };
  }>;
  clientAssignments?: Array<{
    buyer: {
      buyerId: string;
      storeName: string;
      owner: string;
      address: string;
      avatar: string | null;
    };
  }>;
  fieldReports: Array<{
    id: string;
    date: Date;
    location: string | null;
    startTime: string | null;
    endTime: string | null;
    activities: unknown;
    notes: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
  salesTargets: Array<{
    id: string;
    period: string;
    goal: number;
    achieved: number;
    unitsSold: number;
    createdAt: Date;
    updatedAt: Date;
  }>;
  favoriteProducts: Array<{
    productId: number; // Foreign key from FavoriteProduct model
    variantScope: string;
    variantOptionIds: unknown;
    product: {
      productId: string;
      name: string;
      productType: string;
      brand: string;
      images: string[];
      variantOptions: Array<{
        isDefault: boolean;
        sellingPrice: number;
      }>;
    };
  }>;
  bio: string | null;
  sex: string | null;
};

type SalesTeamModel = {
  id: string;
  name: string;
  userId: number | null;
  createdAt: Date;
  updatedAt: Date;
  members?: SalesAgentModel[];
  memberships?: Array<{ agent: SalesAgentModel }>;
};

const mapSalesAgent = (agent: SalesAgentModel) => {
  return {
    id: agent.id,
    name: agent.name,
    email: agent.email,
    phone: agent.phone,
    role: agent.role,
    username: agent.username,
    hasPassword: Boolean(agent.passwordHash),
    status: agent.status,
    avatar: agent.avatar,
    territory: agent.territory,
    bio: agent.bio,
    sex: agent.sex,
    teamId: agent.teamId,
    teamName:
      (agent.teamMemberships || [])
        .map((membership) => membership.team?.name)
        .filter((name): name is string => Boolean(name))
        .join(', ') || agent.team?.name || undefined,
    userId: agent.userId,
    assignedClients: (agent.clientAssignments || []).map((link) => ({
      buyerId: link.buyer.buyerId,
      storeName: link.buyer.storeName ?? '',
      owner: link.buyer.owner ?? '',
      address: link.buyer.address ?? '',
      avatar: link.buyer.avatar ?? null,
    })),
    assignedClientCount: (agent.clientAssignments || []).length,
    favoriteProducts: (agent.favoriteProducts || []).map((fp) => ({
      productId: fp.product.productId,
      productDbId: (fp as { productId: number }).productId, // Database ID from FavoriteProduct relation (foreign key)
      name: fp.product.name,
      productType: fp.product.productType,
      brand: fp.product.brand,
      images: fp.product.images,
      sellingPrice: fp.product.variantOptions?.find((vo) => vo.isDefault)?.sellingPrice 
        ? parseMoney(fp.product.variantOptions.find((vo) => vo.isDefault)!.sellingPrice)
        : 0, // Convert Decimal to number
      variantScope: fp.variantScope,
      variantOptionIds: parseVariantOptionIds(fp.variantOptionIds),
    })),
    fieldReports: (agent.fieldReports || []).map((fr) => ({
      id: fr.id,
      date: fr.date.toISOString(),
      location: fr.location,
      startTime: fr.startTime,
      endTime: fr.endTime,
      activities: fr.activities as Record<string, unknown> | null,
      notes: fr.notes,
      createdAt: fr.createdAt.toISOString(),
      updatedAt: fr.updatedAt.toISOString(),
    })),
    salesTargets: (agent.salesTargets || []).map((st) => ({
      id: st.id,
      period: st.period,
      goal: parseMoney(st.goal), // Convert Decimal to number
      achieved: parseMoney(st.achieved), // Convert Decimal to number
      unitsSold: st.unitsSold,
      createdAt: st.createdAt.toISOString(),
      updatedAt: st.updatedAt.toISOString(),
    })),
    createdAt: agent.createdAt.toISOString(),
    updatedAt: agent.updatedAt.toISOString(),
  };
};

const mapSalesTeam = (team: SalesTeamModel) => {
  const members = team.memberships?.map((membership) => membership.agent) ?? team.members ?? [];
  return {
    id: team.id,
    name: team.name,
    memberIds: members.map((member) => member.id),
    members: members.map((member) => mapSalesAgent(member)),
    userId: team.userId,
    createdAt: team.createdAt.toISOString(),
    updatedAt: team.updatedAt.toISOString(),
  };
};

const fetchSalesAgentsConnection = async (args: {
  userId: number;
  page?: number;
  limit?: number;
  search?: string | null;
  role?: string | null;
  status?: string | null;
  teamId?: string | null;
}) => {
  const { userId, page = 1, limit = 50, search, role, status, teamId } = args;
  const { page: safePage, limit: safeLimit } = sanitizePagination(page, limit);

  const whereClause: {
    userId: number;
    OR?: Array<{
      name?: { contains: string; mode: 'insensitive' };
      email?: { contains: string; mode: 'insensitive' };
      phone?: { contains: string; mode: 'insensitive' };
      territory?: { contains: string; mode: 'insensitive' };
    }>;
    role?: string;
    status?: string;
    teamId?: string | null;
    teamMemberships?: { some: { salesTeamId: string } };
  } = { userId };

  if (search) {
    whereClause.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
      { territory: { contains: search, mode: 'insensitive' } },
    ];
  }

  if (role && role !== 'All Roles') {
    whereClause.role = role;
  }

  if (status && status !== 'All Status') {
    whereClause.status = status.toLowerCase();
  }

  if (teamId) {
    whereClause.teamMemberships = { some: { salesTeamId: teamId } };
  }

  const salesAgent = getSalesAgentModel();
  const [agents, totalCount] = await Promise.all([
    salesAgent.findMany({
      where: whereClause,
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
      orderBy: { createdAt: 'desc' },
      include: salesAgentRelationInclude,
    }),
    salesAgent.count({ where: whereClause }),
  ]);

  return {
    nodes: agents.map(mapSalesAgent),
    pagination: buildPaginationInfo(safePage, safeLimit, totalCount),
  };
};

const fetchSingleSalesAgent = async (args: { userId: number; id: string }) => {
  const { userId, id } = args;

  const agent = await (prisma as unknown as { salesAgent: { findFirst: (args: unknown) => Promise<SalesAgentModel | null> } }).salesAgent.findFirst({
    where: {
      id,
      userId,
    },
    include: salesAgentRelationInclude,
  });

  if (!agent) {
    return null;
  }

  return mapSalesAgent(agent);
};

const fetchSalesTeamsConnection = async (args: {
  userId: number;
  page?: number;
  limit?: number;
  search?: string | null;
}) => {
  const { userId, page = 1, limit = 50, search } = args;
  const { page: safePage, limit: safeLimit } = sanitizePagination(page, limit);

  const whereClause: {
    userId: number;
    name?: { contains: string; mode: 'insensitive' };
  } = { userId };

  if (search) {
    whereClause.name = { contains: search, mode: 'insensitive' };
  }

  const salesTeam = getSalesTeamModel();
  const [teams, totalCount] = await Promise.all([
    salesTeam.findMany({
      where: whereClause,
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
      orderBy: { createdAt: 'desc' },
      include: {
        memberships: {
          include: {
            agent: {
              include: salesAgentRelationInclude,
            },
          },
        },
      },
    }),
    salesTeam.count({ where: whereClause }),
  ]);

  return {
    nodes: teams.map(mapSalesTeam),
    pagination: buildPaginationInfo(safePage, safeLimit, totalCount),
  };
};

const fetchSingleSalesTeam = async (args: { userId: number; id: string }) => {
  const { userId, id } = args;

  const salesTeam = getSalesTeamModel();
  const team = await salesTeam.findFirst({
    where: {
      id,
      userId,
    },
    include: {
      memberships: {
        include: {
          agent: {
            include: salesAgentRelationInclude,
          },
        },
      },
    },
  });

  if (!team) {
    return null;
  }

  return mapSalesTeam(team);
};

type SalesAgentProductAssignmentInput = {
  productDbId: number;
  productId: string;
  variantScope: string;
  variantOptionIds: number[];
};

const createSalesAgent = async (args: {
  userId: number;
  input: {
    name: string;
    username: string;
    password: string;
    email?: string | null;
    phone?: string | null;
    role?: string | null;
    status?: string | null;
    avatar?: string | null;
    territory?: string | null;
    bio?: string | null;
    sex?: string | null;
    teamId?: string | null;
    productAssignments?: SalesAgentProductAssignmentInput[] | null;
    assignedBuyerIds?: string[] | null;
    fieldReports?: Array<{
      date: string;
      location?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      activities?: Record<string, unknown> | null;
      notes?: string | null;
    }> | null;
    salesTargets?: Array<{
      period: string;
      goal: number;
      achieved?: number | null;
      unitsSold?: number | null;
    }> | null;
  };
}) => {
  const { userId, input } = args;

  if (!input.name || !input.username || !input.password) {
    throw new Error('Missing required fields: name, username, password');
  }

  const username = input.username.trim();
  if (!username) {
    throw new Error('Username is required');
  }

  const rawPassword = input.password;
  if (rawPassword !== rawPassword.trim()) {
    throw new Error('Sales agent password must not start or end with spaces.');
  }
  validateSalesAgentPassword(rawPassword);
  const passwordHash = await bcrypt.hash(rawPassword, 12);

  const email = input.email?.trim() ? input.email.trim() : null;
  const phone = input.phone?.trim() ? input.phone.trim() : null;
  const role = input.role?.trim() ? input.role.trim() : null;

  const salesAgent = getSalesAgentModel();
  const existingUsername = await salesAgent.findFirst({
    where: { username },
  });
  if (existingUsername) {
    throw new Error('Sales agent with this username already exists');
  }

  if (email) {
    const existingEmail = await salesAgent.findFirst({
      where: { email },
    });
    if (existingEmail) {
      throw new Error('Sales agent with this email already exists');
    }
  }

  const agent = await prisma.$transaction(async (tx) => {
    const salesAgentModel = (tx as unknown as Record<string, unknown>).salesAgent;
    if (!salesAgentModel || typeof salesAgentModel !== 'object' || !('create' in salesAgentModel)) {
      throw new Error('SalesAgent model not available in transaction. Please run: npx prisma generate and restart the server.');
    }
    const createdAgent = await (salesAgentModel as { create: (args: unknown) => Promise<SalesAgentModel> }).create({
      data: {
        name: input.name,
        username,
        passwordHash,
        email,
        phone,
        role,
        status: input.status || 'active',
        avatar: input.avatar,
        territory: input.territory,
        bio: input.bio,
        sex: input.sex,
        teamId: input.teamId,
        userId,
        fieldReports: input.fieldReports
          ? {
              create: input.fieldReports.map((fr) => ({
                date: new Date(fr.date),
                location: fr.location,
                startTime: fr.startTime,
                endTime: fr.endTime,
                activities: fr.activities || null,
                notes: fr.notes,
              })),
            }
          : undefined,
        salesTargets: input.salesTargets
          ? {
              create: input.salesTargets.map((st) => ({
                period: st.period,
                goal: st.goal,
                achieved: st.achieved || 0,
                unitsSold: st.unitsSold || 0,
              })),
            }
          : undefined,
      },
    });

    if (input.productAssignments && input.productAssignments.length > 0) {
      await getFavoriteProductModel(tx).createMany({
        data: input.productAssignments.map((pa) => ({
          salesAgentId: createdAgent.id,
          productId: pa.productDbId,
          variantScope: pa.variantScope,
          variantOptionIds: pa.variantOptionIds,
        })),
        skipDuplicates: true,
      });
    }

    if (input.assignedBuyerIds && input.assignedBuyerIds.length > 0) {
      await assignBuyersToAgent(tx, userId, createdAgent.id, input.assignedBuyerIds);
    }

    return createdAgent;
  });

  const agentWithRelations = await (prisma as unknown as { salesAgent: { findUnique: (args: unknown) => Promise<SalesAgentModel | null> } }).salesAgent.findUnique({
    where: { id: agent.id },
    include: salesAgentRelationInclude,
  });

  if (!agentWithRelations) {
    throw new Error('Failed to fetch created sales agent');
  }

  return mapSalesAgent(agentWithRelations);
};

const updateSalesAgent = async (args: {
  userId: number;
  input: {
    id: string;
    name?: string | null;
    username?: string | null;
    password?: string | null;
    email?: string | null;
    phone?: string | null;
    role?: string | null;
    status?: string | null;
    avatar?: string | null;
    territory?: string | null;
    bio?: string | null;
    sex?: string | null;
    teamId?: string | null;
    productAssignments?: SalesAgentProductAssignmentInput[] | null;
    assignedBuyerIds?: string[] | null;
    fieldReports?: Array<{
      id?: string | null;
      date: string;
      location?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      activities?: Record<string, unknown> | null;
      notes?: string | null;
    }> | null;
    salesTargets?: Array<{
      id?: string | null;
      period: string;
      goal: number;
      achieved?: number | null;
      unitsSold?: number | null;
    }> | null;
  };
}) => {
  const { userId, input } = args;

  const salesAgent = getSalesAgentModel();
  const existingAgent = await salesAgent.findFirst({
    where: {
      id: input.id,
      userId,
    },
  });

  if (!existingAgent) {
    throw new Error('Sales agent not found or you do not have permission to update it');
  }

  if (input.username !== undefined && input.username !== null) {
    const username = input.username.trim();
    if (!username) {
      throw new Error('Username cannot be empty');
    }
    const usernameTaken = await salesAgent.findFirst({
      where: {
        username,
        NOT: { id: input.id },
      },
    });
    if (usernameTaken) {
      throw new Error('Sales agent with this username already exists');
    }
  }

  const nextEmail =
    input.email !== undefined
      ? (input.email?.trim() ? input.email.trim() : null)
      : undefined;
  if (nextEmail) {
    const emailExists = await salesAgent.findFirst({
      where: {
        email: nextEmail,
        NOT: { id: input.id },
      },
    });
    if (emailExists) {
      throw new Error('Sales agent with this email already exists');
    }
  }

  const updatedAgent = await prisma.$transaction(async (tx) => {
    const updateData: Record<string, unknown> = {};

    if (input.name !== undefined) updateData.name = input.name;
    if (input.username !== undefined && input.username !== null) {
      updateData.username = input.username.trim();
    }
    if (input.password !== undefined && input.password !== null && input.password !== '') {
      const rawPassword = input.password;
      if (rawPassword !== rawPassword.trim()) {
        throw new Error('Sales agent password must not start or end with spaces.');
      }
      validateSalesAgentPassword(rawPassword);
      updateData.passwordHash = await bcrypt.hash(rawPassword, 12);
    }
    if (input.email !== undefined) {
      updateData.email = input.email?.trim() ? input.email.trim() : null;
    }
    if (input.phone !== undefined) {
      updateData.phone = input.phone?.trim() ? input.phone.trim() : null;
    }
    if (input.role !== undefined) {
      updateData.role = input.role?.trim() ? input.role.trim() : null;
    }
    if (input.status !== undefined) updateData.status = input.status;
    if (input.avatar !== undefined) updateData.avatar = input.avatar;
    if (input.territory !== undefined) updateData.territory = input.territory;
    if (input.bio !== undefined) updateData.bio = input.bio;
    if (input.sex !== undefined) updateData.sex = input.sex;
    if (input.teamId !== undefined) updateData.teamId = input.teamId;

    const salesAgentModel = (tx as unknown as Record<string, unknown>).salesAgent;
    if (!salesAgentModel || typeof salesAgentModel !== 'object' || !('update' in salesAgentModel)) {
      throw new Error('SalesAgent model not available in transaction. Please run: npx prisma generate and restart the server.');
    }
    const agent = await (salesAgentModel as { update: (args: unknown) => Promise<SalesAgentModel> }).update({
      where: { id: input.id },
      data: updateData,
    });

    if (input.fieldReports !== undefined) {
      await getFieldReportModel(tx).deleteMany({
        where: { salesAgentId: input.id },
      });

      if (input.fieldReports && input.fieldReports.length > 0) {
        await getFieldReportModel(tx).createMany({
          data: input.fieldReports.map((fr) => ({
            salesAgentId: input.id,
            date: new Date(fr.date),
            location: fr.location,
            startTime: fr.startTime,
            endTime: fr.endTime,
            activities: fr.activities || null,
            notes: fr.notes,
          })),
        });
      }
    }

    if (input.salesTargets !== undefined) {
      await getSalesTargetModel(tx).deleteMany({
        where: { salesAgentId: input.id },
      } as never);

      if (input.salesTargets && input.salesTargets.length > 0) {
        await getSalesTargetModel(tx).createMany({
          data: input.salesTargets.map((st) => ({
            salesAgentId: input.id,
            period: st.period,
            goal: st.goal,
            achieved: st.achieved || 0,
            unitsSold: st.unitsSold || 0,
          })),
        });
      }
    }

    if (input.productAssignments !== undefined) {
      await getFavoriteProductModel(tx).deleteMany({
        where: { salesAgentId: input.id },
      });

      if (input.productAssignments && input.productAssignments.length > 0) {
        await getFavoriteProductModel(tx).createMany({
          data: input.productAssignments.map((pa) => ({
            salesAgentId: input.id,
            productId: pa.productDbId,
            variantScope: pa.variantScope,
            variantOptionIds: pa.variantOptionIds,
          })),
          skipDuplicates: true,
        });
      }
    }

    if (input.assignedBuyerIds !== undefined) {
      await assignBuyersToAgent(tx, userId, input.id, input.assignedBuyerIds ?? []);
    }

    return agent;
  });

  const agentWithRelations = await (prisma as unknown as { salesAgent: { findUnique: (args: unknown) => Promise<SalesAgentModel | null> } }).salesAgent.findUnique({
    where: { id: updatedAgent.id },
    include: salesAgentRelationInclude,
  });

  if (!agentWithRelations) {
    throw new Error('Failed to fetch updated sales agent');
  }

  return mapSalesAgent(agentWithRelations);
};

const fetchSalesAgentOrders = async (args: {
  userId: number;
  agentId: string;
  page?: number;
  limit?: number;
}) => {
  const { userId, agentId, page = 1, limit = 10 } = args;
  const { page: safePage, limit: safeLimit } = sanitizePagination(page, limit);

  const salesAgent = getSalesAgentModel();
  const agent = await salesAgent.findFirst({
    where: { id: agentId, userId },
    include: { clientAssignments: { select: { buyerId: true } } },
  });

  if (!agent) {
    throw new Error('Sales agent not found or you do not have permission to view it');
  }

  const buyerIds = (
    (agent as { clientAssignments?: Array<{ buyerId: string }> }).clientAssignments || []
  ).map((link) => link.buyerId);

  if (buyerIds.length === 0) {
    return {
      nodes: [],
      pagination: buildPaginationInfo(safePage, safeLimit, 0),
    };
  }

  const whereClause = {
    userId,
    buyerId: { in: buyerIds },
    isDeleted: false,
  };

  const [orders, totalCount] = await Promise.all([
    prisma.order.findMany({
      where: whereClause,
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
      orderBy: { orderDate: 'desc' },
      include: {
        orderItemsRel: {
          select: {
            id: true,
            packageQuantity: true,
            packageType: true,
            piecesPerPackage: true,
            subtotal: true,
            productNameSnapshot: true,
            productSkuSnapshot: true,
            variantNameSnapshot: true,
            productImageSnapshot: true,
            promotionDetailsSnapshot: true,
            moqSnapshot: true,
            product: { select: { name: true, images: true } },
          },
        },
      },
    }),
    prisma.order.count({ where: whereClause }),
  ]);

  return {
    nodes: orders.map((order) => {
      const lines = (order.orderItemsRel ?? []).map((item) => {
        const piecesPerPackage = item.piecesPerPackage && item.piecesPerPackage > 0 ? item.piecesPerPackage : 1;
        const packageQuantity = item.packageQuantity ?? 0;
        const freePieces = Math.max(
          0,
          calculateOrderItemPromotion(
            item.promotionDetailsSnapshot,
            packageQuantity,
            piecesPerPackage,
            item.moqSnapshot,
          )?.freeQty || 0,
        );
        const image =
          item.productImageSnapshot?.trim() ||
          item.product?.images?.find((url) => typeof url === 'string' && url.trim()) ||
          null;
        return {
          id: item.id,
          productName: item.productNameSnapshot?.trim() || item.product?.name?.trim() || 'Product',
          productSku: item.productSkuSnapshot ?? null,
          variantName: item.variantNameSnapshot ?? null,
          image,
          packageType: item.packageType?.trim() || 'Piece',
          packageQuantity,
          piecesPerPackage,
          pieces: linePieces(packageQuantity, piecesPerPackage),
          freePieces,
          subtotal: parseMoney(item.subtotal),
        };
      });
      return {
        orderId: order.orderId,
        buyerId: order.buyerId,
        storeName: order.storeName,
        orderStatus: order.orderStatus,
        orderDate: order.orderDate.toISOString(),
        totalAmount: parseMoney(order.totalAmount),
        unitsSold: lines.reduce((sum, line) => sum + line.pieces, 0),
        itemCount: lines.length,
        stockLevels: stockLevelsFromLines(lines),
        lines,
      };
    }),
    pagination: buildPaginationInfo(safePage, safeLimit, totalCount),
  };
};

const deleteSalesAgent = async (args: { userId: number; id: string }) => {
  const { userId, id } = args;

  const agent = await (prisma as unknown as { salesAgent: { findFirst: (args: unknown) => Promise<SalesAgentModel | null> } }).salesAgent.findFirst({
    where: {
      id,
      userId,
    },
  });

  if (!agent) {
    throw new Error('Sales agent not found or you do not have permission to delete it');
  }

  const salesAgent = getSalesAgentModel();
  await salesAgent.delete({
    where: { id },
  });

  return {
    success: true,
    deleted: mapSalesAgent(agent as SalesAgentModel),
  };
};

const createSalesTeam = async (args: {
  userId: number;
  input: {
    name: string;
    memberIds: string[];
  };
}) => {
  const { userId, input } = args;

  if (!input.name || !input.memberIds || input.memberIds.length === 0) {
    throw new Error('Missing required fields: name, memberIds');
  }

  // Verify all member IDs exist and belong to the user
  const members = await (prisma as unknown as { salesAgent: { findMany: (args: unknown) => Promise<SalesAgentModel[]> } }).salesAgent.findMany({
    where: {
      id: { in: input.memberIds },
      userId,
    },
  });

  if (members.length !== input.memberIds.length) {
    throw new Error('One or more member IDs are invalid or do not belong to you');
  }

  const team = await prisma.$transaction(async (tx) => {
      const salesTeamModel = (tx as unknown as Record<string, unknown>).salesTeam;
      if (!salesTeamModel || typeof salesTeamModel !== 'object' || !('create' in salesTeamModel)) {
        throw new Error('SalesTeam model not available in transaction. Please run: npx prisma generate and restart the server.');
      }
      const createdTeam = await (salesTeamModel as { create: (args: unknown) => Promise<SalesTeamModel> }).create({
      data: {
        name: input.name,
        userId,
      },
    });

    const membershipModel = (tx as unknown as Record<string, unknown>).salesTeamMember;
    if (!membershipModel || typeof membershipModel !== 'object' || !('createMany' in membershipModel)) {
      throw new Error('SalesTeamMember model not available. Please run: npx prisma generate and restart the server.');
    }
    await (membershipModel as { createMany: (args: unknown) => Promise<{ count: number }> }).createMany({
      data: input.memberIds.map((salesAgentId) => ({
        salesTeamId: createdTeam.id,
        salesAgentId,
      })),
    });

    return createdTeam;
  });

  return {
    id: team.id,
    name: team.name,
    memberIds: input.memberIds,
    members: [],
    userId: team.userId,
    createdAt: team.createdAt.toISOString(),
    updatedAt: team.updatedAt.toISOString(),
  };
};

const updateSalesTeam = async (args: {
  userId: number;
  input: {
    id: string;
    name?: string | null;
    memberIds?: string[] | null;
  };
}) => {
  const { userId, input } = args;

  const salesTeamModel = getSalesTeamModel();
  const existingTeam = await salesTeamModel.findFirst({
    where: {
      id: input.id,
      userId,
    },
  });

  if (!existingTeam) {
    throw new Error('Sales team not found or you do not have permission to update it');
  }

  const updatedTeam = await prisma.$transaction(async (tx) => {
    // Update team name if provided
    if (input.name !== undefined) {
      await (tx as unknown as { salesTeam: { update: (args: unknown) => Promise<SalesTeamModel> } }).salesTeam.update({
        where: { id: input.id },
        data: { name: input.name },
      });
    }

    // Update members if provided
    if (input.memberIds !== undefined) {
      const membershipModel = (tx as unknown as Record<string, unknown>).salesTeamMember;
      if (!membershipModel || typeof membershipModel !== 'object' || !('deleteMany' in membershipModel)) {
        throw new Error('SalesTeamMember model not available. Please run: npx prisma generate and restart the server.');
      }
      const memberships = membershipModel as {
        deleteMany: (args: unknown) => Promise<{ count: number }>;
        createMany: (args: unknown) => Promise<{ count: number }>;
      };
      await memberships.deleteMany({
        where: { salesTeamId: input.id },
      });

      if (input.memberIds && input.memberIds.length > 0) {
        const members = await (tx as unknown as { salesAgent: { findMany: (args: unknown) => Promise<SalesAgentModel[]> } }).salesAgent.findMany({
          where: {
            id: { in: input.memberIds },
            userId,
          },
        });

        if (members.length !== input.memberIds.length) {
          throw new Error('One or more member IDs are invalid or do not belong to you');
        }

        await memberships.createMany({
          data: input.memberIds.map((salesAgentId) => ({
            salesTeamId: input.id,
            salesAgentId,
          })),
        });
      }
    }

    return existingTeam;
  });

  const savedName = input.name !== undefined && input.name !== null ? input.name : existingTeam.name;
  let savedMemberIds = input.memberIds ?? null;
  if (!savedMemberIds) {
    const members = await (prisma as unknown as {
      salesTeamMember: { findMany: (args: unknown) => Promise<Array<{ salesAgentId: string }>> };
    }).salesTeamMember.findMany({
      where: { salesTeamId: existingTeam.id },
      select: { salesAgentId: true },
    });
    savedMemberIds = members.map((member) => member.salesAgentId);
  }

  return {
    id: existingTeam.id,
    name: savedName,
    memberIds: savedMemberIds,
    members: [],
    userId: existingTeam.userId,
    createdAt: existingTeam.createdAt.toISOString(),
    updatedAt: new Date().toISOString(),
  };
};

const deleteSalesTeam = async (args: { userId: number; id: string }) => {
  const { userId, id } = args;

  const salesTeam = getSalesTeamModel();
  const team = await salesTeam.findFirst({
    where: {
      id,
      userId,
    },
    include: {
      memberships: {
        include: {
          agent: true,
        },
      },
    },
  });

  if (!team) {
    throw new Error('Sales team not found or you do not have permission to delete it');
  }

  await prisma.$transaction(async (tx) => {
    const salesTeamModel = (tx as unknown as Record<string, unknown>).salesTeam;
    if (!salesTeamModel || typeof salesTeamModel !== 'object' || !('delete' in salesTeamModel)) {
      throw new Error('SalesTeam model not available in transaction. Please run: npx prisma generate and restart the server.');
    }
    await (salesTeamModel as { delete: (args: unknown) => Promise<SalesTeamModel> }).delete({
      where: { id },
    });
  });

  return {
    success: true,
    deleted: mapSalesTeam(team),
  };
};

// ============================================================================ //
// RESOLVERS
// ============================================================================ //

export const salesResolvers = {
  Query: {
    salesAgents: async (_: unknown, args: {
      userId: number;
      page?: number;
      limit?: number;
      search?: string | null;
      role?: string | null;
      status?: string | null;
      teamId?: string | null;
    }) => {
      return fetchSalesAgentsConnection(args);
    },
    salesAgent: async (_: unknown, args: { userId: number; id: string }) => {
      return fetchSingleSalesAgent(args);
    },
    salesAgentOrders: async (_: unknown, args: {
      userId: number;
      agentId: string;
      page?: number;
      limit?: number;
    }) => {
      return fetchSalesAgentOrders(args);
    },
    salesTeams: async (_: unknown, args: {
      userId: number;
      page?: number;
      limit?: number;
      search?: string | null;
    }) => {
      return fetchSalesTeamsConnection(args);
    },
    salesTeam: async (_: unknown, args: { userId: number; id: string }) => {
      return fetchSingleSalesTeam(args);
    },
  },
  Mutation: {
    createSalesAgent: async (_: unknown, args: Parameters<typeof createSalesAgent>[0]) => {
      return createSalesAgent(args);
    },
    updateSalesAgent: async (_: unknown, args: Parameters<typeof updateSalesAgent>[0]) => {
      return updateSalesAgent(args);
    },
    deleteSalesAgent: async (_: unknown, args: { userId: number; id: string }) => {
      return deleteSalesAgent(args);
    },
    createSalesTeam: async (_: unknown, args: {
      userId: number;
      input: {
        name: string;
        memberIds: string[];
      };
    }) => {
      return createSalesTeam(args);
    },
    updateSalesTeam: async (_: unknown, args: {
      userId: number;
      input: {
        id: string;
        name?: string | null;
        memberIds?: string[] | null;
      };
    }) => {
      return updateSalesTeam(args);
    },
    deleteSalesTeam: async (_: unknown, args: { userId: number; id: string }) => {
      return deleteSalesTeam(args);
    },
  },
};
