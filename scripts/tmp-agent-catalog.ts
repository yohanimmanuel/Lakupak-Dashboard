import {
  messageCreatesSalesAgent,
  resolveSalesAgentFillFromConversation,
} from '../src/lib/lakuAi/createDescribedSales';
import { matchSalesAgentCatalog } from '../src/lib/lakuAi/resolveSalesAgentAssignments';

const first = 'Buatkan saya sales bernama andi haji, dengan client yohan. sales ini menawarkan semua produk yang ada di lakupak kecuali peppero. target 10 juta desember';
const follow = 'email: andih@gmail.com\ntelepon: +62 8132857215\nPerannya: Sales Manager\nWilayah ada di Banten';
console.log('creates', messageCreatesSalesAgent(first));
const draft = resolveSalesAgentFillFromConversation(follow, [
  { role: 'user', content: first },
]);
console.log({
  name: draft?.name,
  role: draft?.role,
  territory: draft?.territory,
  email: draft?.email,
  phone: draft?.phone,
  clients: draft?.clientNames,
  mode: draft?.productMode,
  excluded: draft?.excludedProductNames,
  targets: draft?.targets,
});
const matched = matchSalesAgentCatalog(draft!, [
  { id: 1, productId: 'LKP-1', name: 'Teh Botol Sosro Fruit Tea', brand: 'Sosro' },
  { id: 2, productId: 'LKP-2', name: 'Peperro snacks', brand: 'PEPERRO' },
  { id: 3, productId: 'LKP-3', name: 'Bango Kecap Manis', brand: 'Bango' },
], [
  { buyerId: 'B-1', storeName: "Jane's RETAIL", owner: 'Jane' },
  { buyerId: 'B-2', storeName: 'Warung Indah Sekali', owner: 'Yohan Immanuel Hendrajaya' },
]);
console.log('clients', matched.clients);
console.log('products', matched.products.map((row) => row.name));
console.log('miss', matched.unmatchedProducts, matched.unmatchedClients);
console.log('team not agent', messageCreatesSalesAgent('Buatkan tim penjualan Jakarta dengan anggota Andi'));
