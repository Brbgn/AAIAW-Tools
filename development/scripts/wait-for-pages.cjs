/* Wait for the public Pages deployment for the exact main commit. CI uses its read-only token. */
'use strict';
const fs=require('node:fs/promises');
const {URLSearchParams}=require('node:url');
const {AbortSignal}=globalThis;
const {setTimeout:pause}=require('node:timers/promises');
const SITE_URL='https://brbgn.github.io/AAIAW-Tools/';
const ENVIRONMENT='github-pages';

class GitHubRateLimitError extends Error {}

async function waitForPages({repo,sha,token,request=fetch,sleep=pause,attempts=16,delay=15000,log=console.log}){
  if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)||!(/^[a-f0-9]{40}$/i).test(sha))throw Error('Missing GitHub repository or main commit SHA.');
  const api='https://api.github.com/repos/'+repo;
  const query=new URLSearchParams({sha,environment:ENVIRONMENT,per_page:'5'});
  const headers={Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Cache-Control':'no-cache'};
  if(token)headers.Authorization='Bearer '+token;
  async function get(route){
    const r=await request(api+route,{headers,redirect:'error',signal:AbortSignal.timeout(10000)});
    if(r.status===429 || (r.status===403 &&
         (r.headers.get('x-ratelimit-remaining')==='0'||r.headers.has('retry-after')))){
      throw new GitHubRateLimitError('GitHub API rate limited the deployment lookup (HTTP '+r.status+'). The live site was not tested.');
    }
    if(!r.ok)throw Error('GitHub API HTTP '+r.status);
    return r.json();
  }
  for(let i=0;i<attempts;i++){
    try{
      const main=await get('/git/ref/heads/main');
      if(!/^[a-f0-9]{40}$/i.test(main.object?.sha??''))throw Error('Missing main SHA in GitHub API response.');
      if(main.object.sha!==sha){
        log('A newer commit is on main. Skipping verification for '+sha+'.');
        return false;
      }
      const deployments=await get('/deployments?'+query);
      for(const d of deployments){
        if(!Number.isSafeInteger(d.id)||d.id<1||d.environment!==ENVIRONMENT||d.ref!=='main'||d.sha!==sha)continue;
        // An older success followed by an inactive or failed status is not a current deployment.
        const [latest]=await get('/deployments/'+d.id+'/statuses?per_page=1');
        if(latest?.state==='success'&&latest.environment_url?.replace(/\/$/,'')===SITE_URL.replace(/\/$/,'')){
          log('Verified successful Pages deployment '+d.id+' for '+sha+'.');
          return true;
        }
      }
      log('Pages has not deployed '+sha+' yet (attempt '+(i+1)+'/'+attempts+').');
    }catch(error){
      if(error instanceof GitHubRateLimitError)throw error;
      log('Could not confirm Pages deployment on attempt '+(i+1)+'/'+attempts+': '+error.message);
    }
    if(i+1<attempts)await sleep(delay);
  }
  throw Error('Timed out waiting for a successful Pages deployment of '+sha+'. The live site was not tested.');
}
if(require.main===module){
  waitForPages({repo:process.env.GITHUB_REPOSITORY,sha:process.env.GITHUB_SHA,token:process.env.AAIAW_DEPLOYMENTS_TOKEN})
    .then(ready=>fs.appendFile(process.env.GITHUB_OUTPUT,'ready='+ready+'\n'))
    .catch(error=>{console.error(error.message);process.exitCode=1;});
}
module.exports={waitForPages,SITE_URL};
