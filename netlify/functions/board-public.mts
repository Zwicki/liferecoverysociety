import { assertOrgId } from '../../src/shared/board/validate';
import { boardCollection } from '../lib/board/firebaseAdmin';

/**
 * GET /api/board-public?organizationId=lrs[&type=minutes|summary|policy]
 * PUBLIC, read-only feed of items the board explicitly published. Cached 5 minutes.
 * The public website never loads Firebase; it calls this endpoint instead.
 */
export default async (req: Request): Promise<Response> => {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=300, s-maxage=300',
  };
  if (req.method !== 'GET') return new Response(JSON.stringify({ ok: false, error: { code: 'method', message: 'Use GET.' } }), { status: 405, headers });
  try {
    const url = new URL(req.url);
    const orgId = assertOrgId(url.searchParams.get('organizationId') || 'lrs');
    const type = url.searchParams.get('type');
    const snap = await boardCollection('lrs_board_public_items')
      .where('organizationId', '==', orgId)
      .where('isPublished', '==', true)
      .orderBy('publishedAt', 'desc')
      .limit(200)
      .get();
    const items = snap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          itemType: x.itemType,
          title: x.title,
          meetingDate: x.meetingDate || null,
          docType: x.docType || null,
          summary: x.summary || null,
          bodyMarkdown: x.bodyMarkdown || '',
          publishedAt: x.publishedAt?.toDate?.().toISOString?.() || null,
        };
      })
      .filter((i) => !type || i.itemType === type);
    return new Response(JSON.stringify({ ok: true, data: { items } }), { status: 200, headers });
  } catch (err) {
    const notConfigured = err instanceof Error && err.message.includes('not configured');
    return new Response(
      JSON.stringify({ ok: true, data: { items: [], notice: notConfigured ? 'Transparency feed is being set up.' : 'Temporarily unavailable.' } }),
      { status: 200, headers: { ...headers, 'Cache-Control': 'public, max-age=60' } }
    );
  }
};
