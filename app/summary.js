// AI 自动摘要：优先 Workers AI（env.AI），无绑定/超限/失败时回退到正文截取。
// 与 translation.js 共用 translation_budget 每日预算，避免 AI 调用失控。
const MODEL = '@cf/meta/llama-3.1-8b-instruct';

export function extractiveSummary(markdown) {
  const plain = String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`~\-]{1,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > 140 ? `${plain.slice(0, 140)}…` : plain;
}

function plainText(markdown, max = 6000) {
  return String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

async function reserveBudget(env) {
  const dailyLimit = Math.min(1000, Math.max(1, Number.parseInt(env.AI_DAILY_LIMIT || '100', 10) || 100));
  const day = new Date().toISOString().slice(0, 10);
  try {
    const row = await env.DB.prepare(
      'INSERT INTO translation_budget(day,used) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used < ? RETURNING used'
    ).bind(day, dailyLimit).first();
    return Boolean(row);
  } catch {
    return false;
  }
}

/**
 * 生成摘要。返回 { summary, source: 'ai' | 'fallback' }，永不抛错。
 */
export async function generateSummary(env, { title = '', markdown = '' } = {}) {
  const fallback = extractiveSummary(markdown);
  const text = plainText(markdown);
  if (!env.AI || !env.DB || text.length < 80) return { summary: fallback, source: 'fallback' };
  if (!(await reserveBudget(env))) return { summary: fallback, source: 'fallback' };
  try {
    const response = await env.AI.run(MODEL, {
      messages: [
        {
          role: 'system',
          content:
            '你是博客编辑。用与原文相同的语言，为文章写一段 80-140 字的摘要：概括核心观点与结论，不要用「本文介绍了」开头，不要加标题、引号或 Markdown，只输出摘要本身。',
        },
        { role: 'user', content: `标题：${String(title).slice(0, 200)}\n\n正文：${text}` },
      ],
      max_tokens: 256,
      temperature: 0.3,
    });
    const out = String(response?.response || '').replace(/\s+/g, ' ').trim().replace(/^["“]|["”]$/g, '');
    if (out.length >= 20 && out.length <= 400) return { summary: out, source: 'ai' };
  } catch (err) {
    console.error('AI summary failed', err);
  }
  return { summary: fallback, source: 'fallback' };
}
