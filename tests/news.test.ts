import test from 'node:test';
import assert from 'node:assert/strict';
import { newsSettingsInputSchema, newsSearchSchema, newsSettingsSchema, newsMatches, parseNewsFeed, recentNews, safeNewsUrl, parseNewsIntent, type NewsArticle } from '../src/shared/news.ts';

const now=Date.parse('2026-11-18T10:00:00+08:00');
const article=(changes:Partial<NewsArticle>={}):NewsArticle=>({id:'1',title:'芯片设计新进展',source:'新闻源',url:'https://example.com/news/1',publishedAt:new Date(now-3600000).toISOString(),excerpt:'服务器性能测试',...changes});
test('news defaults to computer industry while accepting arbitrary user industries and bounded time windows',()=>{
  assert.deepEqual(newsSettingsSchema.parse({}),{industry:'计算机',days:7,provider:'feeds'});
  assert.equal(newsSettingsSchema.parse({industry:' 医疗器械 '}).industry,'医疗器械');
  for(const invalid of [{industry:''},{days:30},{industry:'x',url:'file:///x'},{provider:'unknown'}])assert.equal(newsSettingsInputSchema.safeParse(invalid).success,false);
  assert.equal(newsSearchSchema.safeParse({command:'shell'}).success,false);
});
test('RSS parsing preserves publisher dates, decodes text and strips markup without executing or expanding entities',()=>{
  const xml='<rss><channel><item><title><![CDATA[芯片 &amp; 软件]]></title><link>https://example.com/a?utm_source=rss</link><pubDate>Wed, 18 Nov 2026 01:00:00 GMT</pubDate><description>&lt;p&gt;新进展&lt;/p&gt;&lt;script&gt;bad()&lt;/script&gt;</description></item><item><title>缺日期</title><link>https://example.com/b</link></item></channel></rss>';
  const parsed=parseNewsFeed(xml,'来源');assert.equal(parsed.length,1);assert.equal(parsed[0].title,'芯片 & 软件');assert.equal(parsed[0].excerpt,'新进展');assert.equal(parsed[0].publishedAt,'2026-11-18T01:00:00.000Z');assert.equal(parsed[0].url,'https://example.com/a');
  for(const invalid of ['<html>请验证</html>','<!DOCTYPE rss [<!ENTITY file SYSTEM "file:///C:/x">]><rss><channel/></rss>'])assert.throws(()=>parseNewsFeed(invalid,'来源'));
});
test('recent news excludes unknown, stale and future dates and deduplicates tracked URLs and repeated headlines',()=>{
  const result=recentNews([article(),article({url:'https://example.com/news/1?utm_campaign=test'}),article({url:'https://example.com/other'}),article({title:'另一条',publishedAt:new Date(now-8*86400000).toISOString()}),article({title:'未来',publishedAt:new Date(now+86400000).toISOString()}),article({title:'无时间',publishedAt:'invalid'})],7,now);
  assert.equal(result.length,1);assert.equal(result[0].id,'news-1');
});
test('industry filtering handles computer synonyms and independent non-computer sectors without forcing tech results',()=>{
  assert.equal(newsMatches(article(),'计算机'),true);
  assert.equal(newsMatches(article({title:'医药企业公布临床试验结果',excerpt:'医疗器械研发'}),'医药'),true);
  assert.equal(newsMatches(article(),'医药'),false);
  assert.equal(newsMatches(article({title:'新能源电池产业发展',excerpt:''}),'新能源、医药'),true);
  assert.equal(newsMatches(article({title:'rain weather',excerpt:''}),'计算机'),false);
  assert.equal(newsMatches(article({title:'苹果电视剧获格莱美提名',excerpt:'Apple TV 剧集受到关注'}),'计算机'),false);
});
test('news commands use saved industry by default and allow a one-off sector and time range while leaving writes to the assistant',()=>{
  assert.deepEqual(parseNewsIntent('帮我找最近的行业新闻'),{brief:false});
  assert.deepEqual(parseNewsIntent('帮我查一下近三天医药行业的新闻'),{industry:'医药',days:3,brief:false});
  assert.deepEqual(parseNewsIntent('给我看看今天新能源汽车行业的新闻'),{industry:'新能源汽车',days:1,brief:false});
  assert.deepEqual(parseNewsIntent('汇总本周计算机行业新闻，生成简报'),{industry:'计算机',days:7,brief:true});
  assert.deepEqual(parseNewsIntent('刷新新闻'),{brief:false,refresh:true});
  assert.deepEqual(parseNewsIntent('帮我重新查近三天医药新闻'),{industry:'医药',days:3,brief:false,refresh:true});
  for(const text of ['不要查新闻','帮我记下来最近的新闻','明天九点提醒我看新闻','比如帮我查最近的行业新闻','每天查一次新闻','如何实现新闻插件'])assert.equal(parseNewsIntent(text),null,text);
});
test('news links cannot open local files, credentials, internal addresses or executable schemes',()=>{
  for(const url of ['file:///C:/x','javascript:alert(1)','https://127.0.0.1/x','https://0x7f000001/x','https://10.1.2.3/x','http://[::1]/','https://192.168.1.2/x','https://a:b@example.com/x','https://example.com:9999/','obsidian://open?vault=x'])assert.equal(safeNewsUrl(url),null,url);
  assert.equal(safeNewsUrl('https://news.example.com/a?x=1&utm_source=rss#top'),'https://news.example.com/a?x=1');
});
