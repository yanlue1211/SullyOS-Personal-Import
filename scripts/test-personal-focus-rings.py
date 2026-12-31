"""Actual personal App entrypoints on synthetic data; no live API.
Set CHROMIUM_EXECUTABLE and QA_PORT for a running Vite.
--baseline captures original state for before/after comparisons.
"""
import os, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

baseline='--baseline' in sys.argv
origin='http://127.0.0.1:'+os.getenv('QA_PORT','5197')
out=Path('output/personal-focus-rings')
out.mkdir(parents=True,exist_ok=True)
def route(r):
    if r.request.url.startswith(origin):
        if 'tailwind.cdn.js' in r.request.url:
            return r.fulfill(body=Path('public/vendor/tailwind-3.4.17.js').read_bytes(),content_type='application/javascript')
        return r.continue_()
    return r.abort()
def style(e):
    return e.evaluate('(n)=>({outline:getComputedStyle(n).outlineStyle,shadow:getComputedStyle(n).boxShadow,border:getComputedStyle(n).borderWidth,visible:n.matches(":focus-visible"),image:getComputedStyle(n).backgroundImage,after:getComputedStyle(n,"::after").content})')
def screenshot(page,name,width):
    page.screenshot(path=str(out/f'{"before" if baseline else "after"}-{name}-{width}.png'))
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (390,320):
        page=browser.new_page(viewport={'width':width,'height':844 if width==390 else 740},has_touch=True,is_mobile=True,reduced_motion='reduce')
        page.route('**/*',route)
        page.goto(origin+'/test/fixtures/anyu-appearance.html',wait_until='domcontentloaded',timeout=90000)
        role=page.get_by_label('安愈角色')
        picker=page.get_by_label('安愈主题')
        wrapper=picker.locator('xpath=..')
        role.wait_for(timeout=90000)
        role_border=style(role)['border']
        role.tap()
        role.select_option('qa-health-b')
        page.keyboard.press('Escape')
        assert role.input_value()=='qa-health-b'
        # Native select may count as focus-visible on mobile after selection.
        role.focus()
        actual=style(role)
        screenshot(page,'anyu-role',width)
        if not baseline:
            assert actual['outline']=='none' and actual['border']==role_border,actual
            assert role.get_attribute('data-pointer-focus')=='true' and actual['image']=='none' and actual['shadow']=='none',actual
        picker.tap()
        picker.select_option('blue')
        page.keyboard.press('Escape')
        assert page.locator('.anyu').get_attribute('data-thread')=='blue'
        picker.focus()
        actual=style(wrapper)
        if baseline: assert actual['outline']!='none',actual
        else: assert actual['outline']=='none' and actual['after']=='none' and wrapper.get_attribute('data-pointer-focus')=='true',actual
        screenshot(page,'anyu-theme',width)
        page.close()
        page=browser.new_page(viewport={'width':width,'height':844},has_touch=True,is_mobile=True,reduced_motion='reduce')
        page.route('**/*',route)
        page.goto(origin+'/test/fixtures/tapnest.html',wait_until='domcontentloaded',timeout=90000)
        picker=page.get_by_label('桌宠主题')
        picker.wait_for(state='attached',timeout=90000)
        picker.tap()
        picker.select_option('yellow')
        page.keyboard.press('Escape')
        picker.focus()
        wrapper=picker.locator('xpath=..')
        assert page.locator('.tapnest-app').get_attribute('data-thread')=='yellow'
        actual=style(wrapper)
        if baseline: assert actual['outline']!='none',actual
        else: assert actual['outline']=='none' and actual['after']=='none' and wrapper.get_attribute('data-pointer-focus')=='true',actual
        screenshot(page,'tapnest-theme',width)
        page.close()
        print('PASS',width,'baseline' if baseline else 'candidate',flush=True)
    if not baseline:
        # A real keyboard-only context still has visible focus on both native
        # selects (internal underline), without a painted outer contour.
        page=browser.new_page(viewport={'width':390,'height':844})
        page.route('**/*',route)
        page.goto(origin+'/test/fixtures/anyu-appearance.html',wait_until='domcontentloaded',timeout=90000)
        role=page.get_by_label('安愈角色')
        picker=page.get_by_label('安愈主题')
        role.wait_for(timeout=90000)
        page.keyboard.press('Tab')
        page.keyboard.press('Tab')
        assert role.evaluate('(n)=>document.activeElement===n'),style(role)
        assert style(role)['visible'] and style(role)['image'].startswith('linear-gradient'),style(role)
        page.keyboard.press('Tab')
        assert picker.evaluate('(n)=>document.activeElement===n')
        assert style(picker.locator('xpath=..'))['after']!='none',style(picker.locator('xpath=..'))
        # Mouse activation while keyboard focused must clear the cue too.
        picker.click()
        assert style(picker.locator('xpath=..'))['after']=='none'
        page.keyboard.press('Escape')
        page.close()
        print('PASS keyboard Tab focus',flush=True)
    browser.close()
