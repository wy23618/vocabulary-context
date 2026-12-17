import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createService } from '../server/service.mjs';
import { startHarness } from './harness.mjs';

const directory = await mkdtemp(path.join(tmpdir(), 'elis-recovery-'));
const service = createService({dataDir:directory});
const call = (name,args={}) => service.execute(name,{...args,request_id:randomUUID()});
const harness = await startHarness(service);
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  const batch = await call('add_words',{text:'retain：Keep in mind\ntravel'});
  const added = await call('confirm_import',{import_id:batch.import_id,items:batch.items});
  await call('select_target_words',{mode:'manual',manual_ids:[added.words[0].id]});
  const page = await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  harness.setOffline('transport');
  await page.goto(harness.url);
  const ui = page.frameLocator('#app');
  const button = name => ui.getByRole('button',{name,exact:true});
  await expect(button('重新连接')).toBeEnabled();
  harness.setOffline(false);
  await button('重新连接').click();
  await expect(ui.locator('.word-row')).toHaveCount(2);
  await page.evaluate(() => window.sendToolResult({structuredContent:{words:[]}}));
  await ui.getByRole('searchbox').fill('ＫＥＥＰ');
  await expect(ui.locator('.word-row')).toHaveCount(1);
  await ui.locator('.row-more summary').click();
  await button('编辑备注').click();
  await ui.getByLabel('单词备注').fill('保持记忆');
  await button('保存备注').click();
  await expect(ui.locator('.word-row')).toHaveCount(0);
  await ui.getByRole('searchbox').fill('');
  await expect(ui.locator('.word-row')).toHaveCount(2);
  await expect(ui.locator('.word-list')).toContainText('保持记忆');
  await button('英语交流').click();
  await ui.getByLabel('话题',{exact:true}).fill('家庭');
  await ui.getByLabel('自定义开场白').fill('Old custom opening');
  await button('阅读').click();
  await ui.getByLabel('主题',{exact:true}).fill('旅行');
  await ui.getByLabel('篇幅',{exact:true}).selectOption('custom');
  await ui.getByRole('spinbutton').first().fill('600');
  await expect(button('生成阅读')).toBeDisabled();
  await ui.getByLabel('篇幅',{exact:true}).selectOption('standard');
  await page.evaluate(() => {window.rejectMessages = true;});
  await button('生成阅读').click();
  await ui.locator('.message-recovery summary').click();
  const task = service.repository.objects('generation')[0];
  assert.ok((await ui.getByLabel('待发送的练习请求').inputValue()).includes(task.id));
  await page.evaluate(() => {window.rejectMessages = false;});
  await button('继续完成已准备的文章').click();
  await expect.poll(() => harness.messages.length).toBe(1);
  assert.equal(service.repository.objects('generation').length,1);
  await button('改为英语交流 →').click();
  await expect(ui.getByLabel('自定义开场白')).toHaveValue(/travel/i);
  await page.evaluate(() => {window.rejectMessages = true;});
  await button('开始交流').click();
  await ui.locator('.message-recovery summary').click();
  const first = service.repository.objects('conversation')[0];
  assert.ok((await ui.getByLabel('待发送的练习请求').inputValue()).includes(first.id));
  await page.evaluate(() => {window.rejectMessages = false;});
  await button('开始交流').click();
  await expect(ui.locator('.voice-ready')).toBeVisible();
  assert.equal(service.repository.objects('conversation').length,1);
  await page.evaluate(article => window.sendToolResult({structuredContent:{article}}),{
    generation_id:task.id,lesson_id:'late-fixture',title:'Late delivery',topic:'旅行',
    created_at:new Date().toISOString(),word_count:2,config:task.config,target_words:task.words,
    article:'Example only.',word_map:[]
  });
  await expect(ui.locator('.conversation-workspace')).toBeVisible();
  await call('record_conversation_usage',{conversation_id:first.id,actor:'user',text:'I like travel.',turn_id:'example'});
  const review = await call('save_conversation_review',{conversation_id:first.id,summary:'练习了旅行表达。',strengths:['表达清楚'],gaps:[],next_steps:['描述旅程']});
  await page.evaluate(value => window.sendToolResult({structuredContent:value}),review);
  await button('开始新一轮交流').click();
  await expect.poll(() => service.repository.objects('conversation').length).toBe(2);
  await expect(ui.locator('.conversation-review')).not.toContainText('练习了旅行表达。');
  assert.deepEqual(errors,[]);
  console.log('Mobile recovery, note edits, reading retry, cross-topic conversation, late delivery and new rounds passed.');
} finally {
  await browser.close(); await harness.close(); service.close();
  await rm(directory,{recursive:true,force:true});
}
