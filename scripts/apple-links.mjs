import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

export const hosts=['studdybuddyapp.com','www.studdybuddyapp.com'];
export function association(prefix,bundle){
  if(!/^[A-Z0-9]{10}$/.test(prefix||'')||!/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+){2,}$/.test(bundle||''))
    throw Error('Set APPLE_APP_PREFIX and APPLE_BUNDLE from the signed application identifier.');
  const components=['/p','/q','/i','/profile','/quiz','/invite/*'].map(path=>({'/':path}));
  return {applinks:{details:[{appIDs:[prefix+'.'+bundle],components}]}};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const body=association(process.env.APPLE_APP_PREFIX,process.env.APPLE_BUNDLE);
  const resource='/.well-known/apple-app-site-association';
  if(process.argv[2]==='generate'){
    const location=new URL('../public'+resource,import.meta.url);
    const current=await readFile(location,'utf8').catch(err=>{if(err.code!=='ENOENT') throw err;});
    if(current) assert.deepEqual(JSON.parse(current),body,'Review existing Apple application IDs before editing');
    else await writeFile(location,JSON.stringify(body,null,2)+'\n',{flag:'wx'});
    console.log('Apple association ready for review. Nothing published.');
  } else if(process.argv[2]==='verify'){
    for (const host of hosts){
      const result=await fetch('https://'+host+resource,{redirect:'manual',signal:AbortSignal.timeout(8000)});
      assert.equal(result.status,200);
      assert.match(result.headers.get('content-type')||'',/^application\/json\b/i);
      assert.deepEqual(await result.json(),body);
      console.log('Verified HTTPS association',host);
    }
  } else throw Error('Choose generate or verify.');
}
