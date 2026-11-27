import { z } from "zod";

const daysSchema = z.union([z.literal(1), z.literal(3), z.literal(7)]);
export const newsSettingsSchema = z.object({
  industry: z.string().trim().min(1).max(100).default("计算机"),
  days: daysSchema.default(7),
  provider: z.enum(["feeds", "tavily"]).default("feeds"),
}).strict();
export type NewsSettings = z.infer<typeof newsSettingsSchema>;
export type NewsSettingsView = NewsSettings & { apiKeyConfigured: boolean };
export const newsSettingsInputSchema = newsSettingsSchema.extend({
  apiKey: z.string().trim().max(1000).optional(),
  clearApiKey: z.boolean().optional(),
}).strict();
export const newsSearchSchema = z.object({
  industry: z.string().trim().min(1).max(100).optional(),
  days: daysSchema.optional(),
  refresh: z.boolean().optional(),
}).strict();
export interface NewsArticle {
  id: string; title: string; url: string; source: string; publishedAt: string; excerpt: string;
}
export interface NewsResult {
  id: string; industry: string; days: 1 | 3 | 7; provider: NewsSettings["provider"];
  searchedAt: string; articles: NewsArticle[]; warnings: string[];
  summary?: { text: string; articleIds: string[] }[];
}
export interface NewsState { settings: NewsSettingsView; lastResult: NewsResult | null }
export const newsResultSchema = z.object({
  id: z.string().uuid(), industry: z.string().max(100), days: daysSchema,
  provider: z.enum(["feeds", "tavily"]), searchedAt: z.string().datetime(),
  articles: z.array(z.object({id:z.string().max(100),title:z.string().max(300),url:z.string().max(2500),source:z.string().max(150),publishedAt:z.string().datetime(),excerpt:z.string().max(700)})).max(20),
  warnings: z.array(z.string().max(500)).max(10),
  summary: z.array(z.object({text:z.string().min(1).max(400),articleIds:z.array(z.string().max(100)).min(1).max(4)}).strict()).max(5).optional(),
}).strict();

export function safeNewsUrl(value: string): string | null {
  try {
    const url = new URL(value), host = url.hostname.toLowerCase();
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port || !host.includes('.') || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || /\.(local|localhost|internal)$/.test(host) || host.includes(':')) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    return url.toString();
  } catch { return null; }
}
function entities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, key: string) => {
    if (key[0] === '#') { const n = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2),16) : Number(key.slice(1)); return n>0&&n<=0x10ffff ? String.fromCodePoint(n) : ''; }
    return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '} as Record<string,string>)[key.toLowerCase()] ?? '';
  });
}
export function newsPlainText(value: string, max = 700): string {
  return entities(entities(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim().slice(0,max);
}
export function parseNewsFeed(xml: string, source: string): NewsArticle[] {
  if (xml.length > 2_000_000 || /<!DOCTYPE|<!ENTITY/i.test(xml) || !/<rss\b/i.test(xml) || !/<channel\b/i.test(xml)) throw new Error(`${source}未返回有效的新闻订阅。`);
  const field = (item: string, tag: string) => item.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`,'i'))?.[1] ?? '';
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].slice(0,250).flatMap((match,index) => {
    const item=match[1], url=safeNewsUrl(newsPlainText(field(item,'link'),2500)), title=newsPlainText(field(item,'title'),300), published=Date.parse(newsPlainText(field(item,'pubDate')));
    return url&&title&&Number.isFinite(published) ? [{id:`feed-${index}`,title,url,source,publishedAt:new Date(published).toISOString(),excerpt:newsPlainText(field(item,'description'))}] : [];
  });
}
const computerTerms = ['计算机','软件','硬件','芯片','半导体','人工智能','科技','数码','服务器','云计算','开源','编程','操作系统','网络安全','电脑','deepseek','openai','nvidia','cpu','gpu','windows','win11','linux','android','iphone','computer','software','hardware','ai'];
export function isComputerIndustry(industry: string): boolean { return /^(计算机(?:行业|科学|技术)?|互联网|IT|computer|computing)$/i.test(industry.trim()); }
export function newsMatches(article: NewsArticle, industry: string): boolean {
  const text=`${article.title} ${article.excerpt}`.toLowerCase();
  const industries=industry.split(/[，,、;；\n]+/).map(term=>term.trim().replace(/行业$/,'')).filter(Boolean);
  const terms=industries.flatMap(term=>isComputerIndustry(term)?computerTerms:[term]);
  if(industries.some(isComputerIndustry)&&/英伟达|微软|苹果|华为|阿里|腾讯|字节/.test(text)&&/财报|营收|裁员|收购|融资|数据中心/.test(text))return true;
  return terms.some(term => /^[a-z]{1,3}$/i.test(term) ? new RegExp(`\\b${term}\\b`,'i').test(text) : text.includes(term.toLowerCase()));
}
export function recentNews(articles: NewsArticle[], days: number, now = Date.now()): NewsArticle[] {
  const urls=new Set<string>(), titles=new Set<string>();
  return articles.filter(item => {const time=Date.parse(item.publishedAt);return Number.isFinite(time)&&time>=now-days*86400000&&time<=now+300000&&!!safeNewsUrl(item.url);})
    .sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).filter(item=>{
      const url=safeNewsUrl(item.url)!, title=item.title.toLowerCase().replace(/[\s\p{P}]/gu,'');
      if(urls.has(url)||titles.has(title))return false;urls.add(url);titles.add(title);return true;
    }).slice(0,20).map((item,index)=>({...item,id:`news-${index+1}`}));
}
/** A narrow read-only shortcut; ordinary requests to record or schedule news stay with the assistant. */
export function parseNewsIntent(text: string): { industry?: string; days?: 1|3|7; brief?: boolean; refresh?: true } | null {
  if(text.length>240||/不要|别帮|不用|比如|例如|假如|记下来|记一|笔记|日程|提醒|每天|每周|定时|为什么|怎么实现|如何实现|功能|插件/.test(text))return null;
  const refresh = /^(?:请|帮我|我想|再|\s)*(?:刷新|更新|重新(?:找|查|搜))/.test(text.trim());
  if(!/新闻|资讯|行业动态/.test(text)||(!refresh && !/找|查|搜|看|了解|最近|最新|今天|这周|本周|近[一二两三七1237]/.test(text)))return null;
  let industry=text.split(/新闻|资讯|行业动态/)[0].replace(/[“”"'：:，,。？！?!]/g,'').trim().replace(/^(?:(?:请|我想|我希望|我|想要|想|可以|能不能|能|你|帮我|帮忙|给我|帮|刷新|更新|重新|再|找|查|搜索|搜|看看|看|了解|一下|一找|一查|整理|汇总|总结|来几条|几条|最新|最近|今天|这周|本周|的|近[一二两三七1237][天日周]|[一二两三七1237][天日周]内)\s*)+/g,'').replace(/(?:最近|最新|今天|这周|本周|近[一二两三七1237][天日周])/g,'').replace(/(?:行业|相关|的)+$/,'').trim();
  if (/^(行业|我关注|我关注的|关注|关注的|一些)?$/.test(industry)) industry='';
  if(industry.length>100)return null;
  return {...(industry?{industry}:{}),...(/今天|24小时|近一天|近1天/.test(text)?{days:1 as const}:/[三3]天/.test(text)?{days:3 as const}:/一周|这周|本周|[七7]天/.test(text)?{days:7 as const}:{}),brief:/简报|总结|汇总|整理/.test(text),...(refresh ? { refresh: true as const } : {})};
}
