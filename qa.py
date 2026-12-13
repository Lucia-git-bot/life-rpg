"""Run python qa.py [index.html] with Playwright and system Chromium."""
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROME','/usr/bin/chromium'))
    p = browser.new_page()
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(Path(sys.argv[1] if len(sys.argv)>1 else 'index.html').resolve().as_uri())
    js = p.evaluate
    for width in (1440, 390, 320):
        p.set_viewport_size({'width':width,'height':800})
        for view in js('Object.keys(views)'):
            js('v=>{location.hash=v;render()}', view)
            assert js('document.documentElement.scrollWidth<=innerWidth'), (width,view)
            assert js('!!document.querySelector("#view h1")')
    print('18 layouts OK')
    js("""() => {
        const s=fresh(), t=s.tasks[0];
        t.xp=20;
        t.config={...template(s,t),quantity:2,cap:4,decay:50};
        localStorage.setItem(KEY,JSON.stringify(validate(s)));
        syncStored();location.hash='quests';render()
    }""")
    card = p.locator('.quest').filter(has=p.locator('[data-action=settle][data-id=s0]')).first
    submit = p.locator('#dialog [type=submit]')
    for xp in [30,7,0]:
        label=card.locator('.reward').inner_text()
        card.locator('[data-action=settle]').click()
        print(label, p.locator('#estimate').inner_text())
        assert str(xp)+' XP' in label or (xp==0 and '上限' in label)
        submit.click()
        p.wait_for_selector('#dialog',state='hidden')
        assert js('state.logs.at(-1).xp')==xp
    p.set_default_timeout(3000)
    p.reload()
    assert js('total(state.logs)')==37
    assert js("""() => {
        const s=fresh(), t=s.tasks[0], c=s.chapters[0];
        const row={...blankAction(day()),taskId:t.id,importId:'test'};
        try {settleBatch(s,[row,row]);return false} catch {}
        if(s.logs.length) return false;
        settleBatch(s,[row]);
        try {settleBatch(s,[row]);return false} catch {}
        try {buildAction(s,t.id,{outcome:'failed'},day());return false} catch {}
        buildAction(s,t.id,{outcome:'failed',note:'反馈',next:'改进'},day());
        if(!ACHIEVEMENTS[2][3](s)||chapterProgress(s,c))return false;
        s.results=c.goals.map(g=>({id:uid(),chapterId:c.id,goalId:g.id,text:'成果',day:day()}));
        return ACHIEVEMENTS[6][3](validate(s)) && s.logs.length===2;
    }"""
    )
    print('Reload, atomic batch, duplicate ID, failure, chapter and badges OK')
    card.locator('[data-action=settle]').click()
    # Simulate a competing write before the storage event reaches this page.
    js("""() => {
        const s=readStored();s.logs=[];s.rev++;
        localStorage.setItem(KEY,JSON.stringify(s))
    }""")
    submit.click()
    p.wait_for_function("document.querySelector('.form-error').textContent.includes('尚未保存')")
    assert js('readStored().logs.length')==0
    assert '30 XP' in p.locator('#estimate').inner_text()
    submit.click()
    p.wait_for_selector('#dialog',state='hidden')
    assert js('total(readStored().logs)')==30
    print('Stale estimate and retry OK')
    with p.expect_download() as download:
        js('exportBackup()')
    backup=download.value.path()
    js("localStorage.setItem(KEY,'bad');syncStored()")
    assert js('blocked')
    p.locator('#backup-file').set_input_files(backup)
    assert '无法读取' in p.locator('#dialog p.warning').locator('..').inner_text()
    submit.click()
    p.wait_for_selector('#dialog',state='hidden')
    assert js('!blocked && total(readStored().logs)===30')
    p.locator('#backup-file').set_input_files(backup)
    submit.wait_for()
    js("localStorage.setItem(KEY,JSON.stringify({...state,notes:'new'}))")
    submit.click()
    p.wait_for_function("document.querySelector('.form-error').textContent.includes('发生变化')")
    assert js("readStored().notes==='new'")
    p.locator('#dialog .cancel').click()
    assert js("""async () => {
        const original=Storage.prototype.setItem, raw=storedValue();
        Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError')};
        try {
          const r=await commit(s=>{s.notes='lost'});
          return !r.ok && storedValue()===raw && state.notes!=='lost';
        } finally { Storage.prototype.setItem=original; }
    }""")
    assert not errors, errors
    print('Backup, recovery, restore conflict, quota and page errors OK')
    # Long history and touch input
    js("""() => {
        const s=readStored(), first=s.logs[0];
        s.logs=Array.from({length:3650},(_,i)=>({...first,id:'log'+i,
          day:day(new Date(Date.now()-(i+1)*86400000))}));
        s.start=s.logs.at(-1).day;
        localStorage.setItem(KEY,JSON.stringify(validate(s)));syncStored()
    }""")
    p.reload()
    assert js('state.logs.length===3650 && total(state.logs)===109500')
    for width in (1440,390):
        q=browser.new_page(viewport={'width':width,'height':840}, has_touch=width==390,
                           is_mobile=width==390)
        q.on('pageerror', lambda e: errors.append(str(e)))
        q.set_default_timeout(4000)
        q.goto(p.url)
        for selector in ['[data-action=settle]', '#dialog [type=submit]']:
            control=q.locator(selector).first
            if width==390:
                control.tap()
            else:
                control.click()
        q.wait_for_selector('#dialog',state='hidden')
        assert q.evaluate('state.logs.length===1 && total(state.logs)>0')
        q.close()
    assert not errors, errors
    print('3650 records, desktop click and mobile tap OK')
    browser.close()
