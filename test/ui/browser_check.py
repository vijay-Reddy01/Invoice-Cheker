import subprocess, time, sys, os
from playwright.sync_api import sync_playwright
srv = subprocess.Popen(["node","server/dev.js"], env={**os.environ,"PORT":"3123","GEMINI_API_KEY":""}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
errors=[]
def ok(c,m):
    print(("PASS " if c else "FAIL ")+m)
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={"width":1400,"height":900})
    pg.on("pageerror", lambda e: errors.append(str(e))); pg.on("dialog", lambda d: d.accept())
    pg.goto("http://localhost:3123"); pg.wait_for_function("document.querySelectorAll('#sample option').length>1")
    def pick(i):
        pg.select_option("#sample", i); pg.wait_for_function("i=>document.querySelector('#message').textContent.startsWith('SAMPLE') && document.querySelector('#document > *').src.includes('/'+i+'.')", arg=i); time.sleep(0.3)
    pick("01"); ok("CHECKS PASSED" in pg.inner_text("#banner"),"clean passes"); ok(pg.is_disabled("#approve"),"approve needs compare tick")
    pg.screenshot(path="/tmp/s1.png")
    pg.check("#compared"); pg.click("#approve"); ok(pg.locator("#register tr").count()==2,"recorded"); ok(pg.is_disabled("#approve"),"no double approve")
    pick("02"); ok("STOP" in pg.inner_text("#banner"),"duplicate blocked"); pg.check("#compared"); ok(pg.is_disabled("#approve"),"blocked without reason")
    pg.screenshot(path="/tmp/s2.png")
    pick("03"); pg.check("#compared"); ok(pg.is_disabled("#approve"),"review needs ticks")
    pg.fill("#f_total","2,488.80"); pg.press("#f_total","Tab"); ok("total does not add up" not in pg.inner_text("#flags").lower(),"edit re-runs checks"); ok("Changed by you" in pg.inner_text("#n_total"),"edit shown")
    pg.fill("#f_vendor_name","<img src=x onerror=window.pwned=1>"); pg.press("#f_vendor_name","Tab"); ok(pg.evaluate("window.pwned")is None,"no script injection")
    pick("07"); ok("Bank details differ" in pg.inner_text("#flags"),"bank change blocked")
    pick("09"); ok("Too hard to read" in pg.inner_text("#flags"),"poor scan blocked"); pg.screenshot(path="/tmp/s9.png")
    with pg.expect_download() as d: pg.click("#export")
    ok("INV-00417" in open(d.value.path()).read(),"CSV export")
    open("/tmp/paid.csv","w").write('vendor,invoice_number,invoice_date,total,currency\n"Greenacre Grounds Maintenance",GA-2291,02/12/2026,"2,588.80",GBP\n')
    pg.set_input_files("#import","/tmp/paid.csv"); time.sleep(0.3); pick("03"); ok("duplicate" in pg.inner_text("#flags").lower(),"imported history catches duplicate")
    pg.set_input_files("#file","public/samples/01.pdf"); time.sleep(1); ok("No AI key" in pg.inner_text("#message") and pg.is_hidden("#review"),"upload without key explains itself")
    pg.set_viewport_size({"width":390,"height":800}); pick("03"); ok(pg.evaluate("document.documentElement.scrollWidth<=390"),"phone width"); 
    ok(not errors,f"no page errors {errors}")
    b.close()
finally: srv.terminate()
