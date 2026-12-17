import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createService } from '../server/service.mjs';
import { startHarness } from './harness.mjs';

const directory = await mkdtemp(path.join(tmpdir(), 'elis-landscape-'));
const service = createService({dataDir:directory,now:()=>new Date('2026-12-17T03:00:00Z')});
const call = (name,args={}) => service.execute(name,{...args,request_id:randomUUID()});
const harness = await startHarness(service,{platform:'mobile',hostContext:{displayMode:'fullscreen'}});
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  const names = 'abandon abnormal academic accumulate achieve acquire adapt adjust admire admit adopt advance amend analyze approach benefit clarify define emerge engage expand focus generate identify imply maintain obtain persist refine resolve sustain verify equivalent'.split(' ');
  while(names.length<302) names.push('word'+String.fromCharCode(97+Math.floor(names.length/26),97+names.length%26));
  const batch = await call('add_words',{text:names.join(' ')});
  const added = await call('confirm_import',{import_id:batch.import_id,items:batch.items.map((item,i) => ({...item,level:i<75 ? 2 : 1}))});
  await call('select_target_words',{mode:'manual',manual_ids:[12,32,0,1,2,3,4,5,6].map(i=>added.words[i].id)});
  await call('save_preferences',{preferences:{filters:{levels:[2],time:'all',query:'',forgotten:false},config:{topic:'人工智能与大学教育',length:'standard'},conversation_draft:{topic:'旅行与文化'}}});
  await mkdir('docs/previews',{recursive:true});
  const page=await browser.newPage({viewport:{width:1180,height:742},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(5000);
  await page.goto(harness.url);
  const ui=page.frameLocator('#app');
  await expect(ui.locator('.session-word')).toHaveCount(9);
  await expect(ui.locator('.match-count')).toHaveText('筛选出 75 词');
  await expect(ui.locator('.muted-count')).toHaveText('302');
  const focus=async (label,area,slug)=>{
    const button=name=>ui.getByRole('button',{name,exact:true});
    const size=()=>ui.locator(area).evaluate(el=>el.clientHeight);
    const before=await size();
    await button(label).tap();
    await expect(ui.locator('.navigation')).toBeHidden();
    await expect(button('退出专注')).toBeInViewport({ratio:1});
    assert.ok(await size()>=before+44);
    if(page.viewportSize().height===742) {
      await page.waitForTimeout(300);
      await page.screenshot({path:'docs/previews/focus-'+slug+'.png'});
    }
    await button('退出专注').tap();
    await expect(ui.locator('.navigation')).toBeVisible();
  };
  for(const [width,height] of [[1180,742],[1024,700],[940,622],[1280,822]]) {
    await page.setViewportSize({width,height});
    await expect.poll(()=>ui.locator('.app-shell').evaluate(el=>el.clientWidth)).toBe(width);
    await expect.poll(()=>ui.locator('.app-shell').evaluate(el=>el.offsetHeight)).toBe(height-22);
    await focus('专注选词','.library-main','library');
    await page.screenshot({path:'docs/previews/landscape-'+width+'.png'});
    const metrics=await ui.locator('.app-shell').evaluate(shell=>{
      const bounds=selector=>shell.querySelector(selector).getBoundingClientRect();
      const visible=(item,list)=>[...shell.querySelectorAll(item)].filter(el=>el.getBoundingClientRect().bottom<=bounds(list).bottom+1).length;
      return {first:bounds('.word-row').top,rows:visible('.word-row','.word-list'),selected:visible('.session-word','.session-word-list'),bottom:bounds('.conversation-start').bottom,overflow:shell.scrollHeight-shell.clientHeight};
    });
    console.log(width,metrics);
    assert.ok(metrics.first<260 && metrics.rows>=8,'At least four full rows above composer');
    assert.equal(metrics.overflow,0,'No outer scrolling');
    assert.equal(metrics.selected,9,'Nine selected words visible together');
    assert.ok(metrics.bottom<=height-22-80,'Composer clearance');
    const pager=await ui.locator('.pagination').boundingBox();
    const tools=await ui.locator('.library-selection-tools').boundingBox();
    assert.ok(Math.abs(pager.y-tools.y)<4 && tools.x+tools.width<=pager.x,'Single non-overlapping toolbar');
    await ui.getByRole('button',{name:'下一页'}).tap();
    await expect(ui.locator('.page-buttons')).toContainText('2 / 7');
    await ui.getByRole('button',{name:'上一页'}).tap();
  }
  const bottomSpace=()=>ui.locator('.app-shell').evaluate(el=>parseFloat(getComputedStyle(el).borderBottomWidth));
  for (const [height,expected] of [[800,80],[750,30],[700,0],[800,80]]) {
    await page.evaluate(height=>window.setHostContext({containerDimensions:{width:1280,height}}),height);
    await expect.poll(bottomSpace).toBe(expected);
    const action=await ui.locator('.conversation-start').boundingBox();
    assert.ok(action.y+action.height<=822-80);
  }
  await page.evaluate(()=>window.setHostContext({containerDimensions:{},safeAreaInsets:{bottom:110,left:0,right:0,top:0}}));
  await expect.poll(bottomSpace).toBe(110);
  await page.evaluate(()=>window.setHostContext({safeAreaInsets:{bottom:0,left:0,right:0,top:0}}));
  await ui.getByRole('button',{name:'本次不练 amend',exact:true}).tap();
  await expect(ui.locator('.session-word')).toHaveCount(8);
  await ui.getByRole('button',{name:'交流设置',exact:true}).tap();
  await expect(ui.getByLabel('话题',{exact:true})).toHaveValue('旅行与文化');
  await ui.getByLabel('话题',{exact:true}).fill('临时话题');
  await ui.getByRole('button',{name:'取消调整'}).tap();
  await expect(ui.locator('.direct-library')).toBeVisible();
  await expect(ui.locator('.practice-options')).toContainText('旅行与文化');
  await ui.getByRole('button',{name:'阅读设置',exact:true}).tap();
  await expect(ui.getByLabel('主题',{exact:true})).toHaveValue('人工智能与大学教育');
  await ui.getByLabel('主题',{exact:true}).fill('阅读与成长');
  await ui.getByRole('button',{name:'应用并留在词库'}).tap();
  await expect(ui.locator('.practice-options')).toContainText('阅读与成长');
  const button = name => ui.getByRole('button',{name,exact:true});
  for (const [width,height] of [[1180,742],[1024,700],[940,622],[1180,590]]) {
    await page.setViewportSize({width,height});
    await expect.poll(()=>ui.locator('.app-shell').evaluate(el=>el.offsetHeight)).toBe(height-22);
    for(const [tab,action,slug] of [['阅读','生成阅读','reading'],['英语交流','开始交流','conversation']]) {
      await button(tab).tap();
      await expect(button(action)).toBeEnabled();
      if(slug==='conversation') await focus('专注交流','.conversation-form','conversation');
      await page.screenshot({path:'docs/previews/'+slug+'-'+width+'x'+(height-22)+'.png'});
      const bounds=await button(action).boundingBox();
      const info=await ui.locator('.task-form').evaluate(el=>[el.clientWidth,el.clientHeight,el.scrollHeight,el.scrollWidth]);
      console.log(width,height,slug,bounds.y+bounds.height,info);
      assert.ok(bounds.y+bounds.height<=height-80);
      if(slug==='conversation'){
        await expect(ui.locator('.chat-word-list input:checked')).toHaveCount(8);
        await button('只看已选').tap();
        await expect(ui.locator('.chat-word-list label')).toHaveCount(8);
        await button('只看已选').tap();
        await ui.locator('.pace-choices button').last().tap();
        await expect(ui.locator('.pace-choices button').last()).toHaveAttribute('aria-pressed','true');
        await ui.locator('.pace-choices button').nth(1).tap();
        const opening=ui.locator('.conversation-preview textarea');
        await expect(opening).toBeInViewport({ratio:1});
        const start=await button(action).boundingBox();
        const original=await opening.inputValue();
        await opening.fill('How would you explain this decision? '.repeat(24));
        await expect(opening).toBeInViewport({ratio:1});
        assert.equal((await button(action).boundingBox()).y,start.y);
        await opening.fill(original);
        continue;
      }
      await expect(ui.locator('.practice-panel .selected-chips>span')).toHaveCount(8);
      await ui.locator('.practice-picker summary').tap();
      await expect(ui.locator('.practice-picker input[type=search]')).toBeInViewport();
      await expect(ui.locator('.conversation-picker-list label').first()).toBeInViewport();
      const expanded=await button(action).boundingBox();
      assert.equal(expanded.y,bounds.y);
      await ui.locator('.practice-picker summary').tap();
    }
  }
  await button('阅读').tap();
  await ui.locator('.practice-picker summary').tap();
  await ui.getByLabel('搜索阅读用词').fill('verify');
  await ui.getByLabel('阅读用词 verify',{exact:true}).check();
  await button('生成阅读').tap();
  await expect(button('暂时停止检查')).toBeInViewport();
  await expect.poll(()=>harness.messages.length).toBe(1);
  assert.match(harness.messages[0].content[0].text,/verify/);
  await button('暂时停止检查').tap();
  await button('英语交流').tap();
  await button('旅行').tap();
  await expect(ui.getByLabel('自定义开场白')).toHaveValue(/travel/i);
  await button('开始交流').tap();
  await expect(ui.locator('.voice-ready')).toBeInViewport();
  await expect(button('结束并复盘')).toBeInViewport();
  await button('聊后复盘 ↓').tap();
  await expect(button('结束并复盘')).toBeInViewport();
  await button('返回话题 ↑').tap();
  await expect(ui.getByLabel('话题',{exact:true})).toBeInViewport();
  await button('结束并复盘').tap();
  await expect(button('等待分析保存…')).toBeInViewport();
  await expect(button('暂时停止等待')).toBeInViewport();
  await button('暂时停止等待').tap();
  await button('词库').tap();
  await button('清空勾选').tap();
  await button('阅读').tap();
  await ui.getByLabel('主题',{exact:true}).fill('无选词时调整主题');
  await expect(button('生成阅读')).toBeDisabled();
  await ui.locator('.practice-picker summary').tap();
  await ui.getByLabel('搜索阅读用词').fill('abandon');
  await ui.getByLabel('阅读用词 abandon',{exact:true}).check();
  await expect(button('生成阅读')).toBeEnabled();
  await expect(ui.getByLabel('主题',{exact:true})).toHaveValue('无选词时调整主题');
} finally {
  await browser.close(); await harness.close(); service.close(); await rm(directory,{recursive:true,force:true});
}
