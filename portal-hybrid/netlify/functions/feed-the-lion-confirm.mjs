// Feed the Lion: /api/feed-the-lion/confirm
import { confirm as handler, fail } from '../lib/feed-the-lion-core.mjs';
export default async (req) => { try { return await handler(req); } catch (e) { return fail(e); } };
export const config = { path: '/api/feed-the-lion/confirm' };
