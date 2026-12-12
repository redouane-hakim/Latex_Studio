import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp,writeFile,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { strict as assert } from 'node:assert';
const directory=await mkdtemp(join(tmpdir(),'latexed-collab-'));
const file=join(directory,'main.tex');
await writeFile(file,'Bonjour');
const server=spawn(process.execPath,['scripts/collaboration.mjs',file],{stdio:['ignore','pipe','inherit']});
const timeout=setTimeout(()=>server.kill(),30000);
let browser;
try{
  const [data]=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Arrêt du serveur');})]);
  const url=String(data).match(/http:\/\/\S+/)?.[0];assert.ok(url);
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  const a=await browser.newPage(),b=await browser.newPage();
  await Promise.all([a.goto(url),b.goto(url)]);
  const first=a.locator('.cm-content'),second=b.locator('.cm-content');
  await second.waitFor();await first.click();await first.press('End');await first.pressSequentially(' partagé');
  await b.waitForFunction(()=>document.querySelector('.cm-content')?.textContent?.includes('partagé'));
  assert.equal(await readFile(file,'utf8'),'Bonjour partagé');
  console.log('Deux fenêtres synchronisées et fichier enregistré.');
}finally{clearTimeout(timeout);await browser?.close();server.kill();await rm(directory,{recursive:true,force:true});}
