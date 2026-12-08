import { NextRequest, NextResponse } from 'next/server';
import { compare } from 'bcryptjs';
import { prisma, runWithSystemBypassDb } from '@/lib/db';
import { 
  validateAuthInput, 
  getSecurityHeaders
} from '../../../../../utils/auth-security';
import { loginRateLimiter } from '../../../../../utils/rateLimiter';
import { auditAuth } from '@/lib/audit';
import { joinOrRequireMembership } from '@/lib/marketplace/access';

export async function POST(req: NextRequest) {
  // Apply rate limiting: 5 attempts per 15 minutes
  const rateLimitResponse = await loginRateLimiter(req);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }
  
  const headers = getSecurityHeaders();
  
  try {
    return await runWithSystemBypassDb(async () => {
    // Parse and validate request body
    let body;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid request format' }, 
        { status: 400, headers }
      );
    }
    
    const { username, password } = body;
    
    // Validate input - username can be email or username
    if (!username || typeof username !== 'string') {
      return NextResponse.json(
        { error: 'Username or email is required' }, 
        { status: 400, headers }
      );
    }
    
    if (!password || typeof password !== 'string') {
      return NextResponse.json(
        { error: 'Password is required' }, 
        { status: 400, headers }
      );
    }
    
    // Check if username is an email
    const isEmail = username.includes('@');
    let user;
    
    if (isEmail) {
      // Login with email
      const emailValidation = validateAuthInput.email(username);
      if (!emailValidation.valid) {
        return NextResponse.json(
          { error: emailValidation.error }, 
          { status: 400, headers }
        );
      }
      
      const normalizedEmail = username.trim().toLowerCase();
      user = await prisma.marketplaceUser.findUnique({ 
        where: { email: normalizedEmail } 
      });
    } else {
      // Login with username
      user = await prisma.marketplaceUser.findUnique({ 
        where: { username: username.trim() } 
      });
    }
    
    if (!user) {
      return NextResponse.json(
        { error: 'Invalid username or password' }, 
        { status: 401, headers }
      );
    }
    
    // Verify password
    if (!user.password) {
      return NextResponse.json(
        { error: 'Invalid username or password' }, 
        { status: 401, headers }
      );
    }
    
    const valid = await compare(password, user.password);
    if (!valid) {
      auditAuth(req, {
        action: 'login',
        actorType: 'marketplace',
        actorId: user.id,
        success: false,
        metadata: { scope: 'marketplace', reason: 'bad_password' },
      });
      return NextResponse.json(
        { error: 'Invalid username or password' }, 
        { status: 401, headers }
      );
    }

    // Only reveal suspension status after successful authentication (avoid user enumeration).
    if (user.isSuspended) {
      auditAuth(req, {
        action: 'login',
        actorType: 'marketplace',
        actorId: user.id,
        success: false,
        metadata: { scope: 'marketplace', reason: 'suspended' },
      });
      return NextResponse.json(
        { error: 'ACCOUNT_SUSPENDED', message: 'Your account has been suspended.' },
        { status: 403, headers }
      );
    }

    // Membership touches Buyer (FORCE RLS). Whole handler runs with system bypass.
    const membership = await joinOrRequireMembership(user.id, body.referralCode);
    if ('error' in membership) {
      auditAuth(req, {
        action: 'login',
        actorType: 'marketplace',
        actorId: user.id,
        success: false,
        metadata: { scope: 'marketplace', reason: membership.code },
      });
      return NextResponse.json(membership, { status: membership.status, headers });
    }

    auditAuth(req, {
      action: 'login',
      actorType: 'marketplace',
      actorId: user.id,
      success: true,
      metadata: {
        scope: 'marketplace',
        distributorId: membership.distributorId,
        membershipAccess: membership.access,
      },
    });
    
    // Generate JWT token
    const { signAccessToken } = await import('../../../../../lib/jwt');
    const token = signAccessToken({
      sub: user.id,
      phone: user.phone || undefined,
      type: 'marketplace',
      distributorId: membership.distributorId,
      tv: user.tokenVersion ?? 0,
    }, '30d');

    const { ensureUserStorefrontSlug } = await import('@/lib/marketplace/storefrontSlug');
    const storefrontSlug = await ensureUserStorefrontSlug(membership.distributorId);
    
    return NextResponse.json({
      token,
      actor: 'retailer',
      membershipAccess: membership.access,
      storefrontSlug: storefrontSlug || null,
      distributorId: membership.distributorId,
      user: {
        id: user.id,
        name: user.name || 'User',
        email: user.email || '',
        address: user.chosenAddress || ''
      }
    }, { 
      status: 200, 
      headers: {
        ...headers,
        'Cache-Control': 'no-store, no-cache, must-revalidate, private'
      }
    });
    });
    
  } catch (error) {
    console.error('Marketplace login failed:', error);
    return NextResponse.json(
      { error: 'An unexpected error occurred. Please try again.' }, 
      { status: 500, headers }
    );
  }
}
