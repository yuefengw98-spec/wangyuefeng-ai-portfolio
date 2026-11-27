import {resumeState, savedVersions, replaceResumeState, replaceSavedVersions, resetSuggestions, isValidSnapshot} from './state.js';
import {ensureResumeSchema, hasResumeContent} from './resume-data.js';
import {validateResume} from './resume-schema.js';
import {commitState, syncFields} from './resume-render.js';
import {showPage} from './auth.js';
import {toast, requestConfirm} from './ui.js';

let frame, ready, previousHash='#home';
const clone = x => JSON.parse(JSON.stringify(x));
function payload() {
  return {resume:clone(ensureResumeSchema()),role:resumeState.role,sectionOrder:resumeState.sectionOrder,sectionTitles:resumeState.sectionTitles,hiddenSections:resumeState.hiddenSections,customSections:clone(resumeState.customSections || [])};
}
function loadCurrent(api) {
  if(resumeState.workshopDocument && resumeState.workshopSchema===JSON.stringify(payload()))api.restore(resumeState.workshopDocument);
  else api.load(payload());
}
function closeWorkshop() {
  frame?.contentWindow?.ResumeWorkshop?.flush();
  frame.hidden=true;document.body.classList.remove('workshop-open');
  history.replaceState(null,'',previousHash);
}
function saveToPlatform() {
  const api=frame.contentWindow.ResumeWorkshop;
  try {
    const result=api.read();validateResume(result.resume);
    const old=clone(resumeState), b=result.resume.basicInfo;
    const next={...old,...result,profile:{...old.profile,name:b.name,phone:b.phone,email:b.email,location:b.location,portfolio:b.website,photo:b.photo,summary:result.resume.summary,education:result.resume.education[0]?.school || '',graduation:result.resume.education[0]?.endDate || ''},facts:[],selected:[],edits:{},demo:api.isSample,workshopDocument:api.capture()};
    next.workshopSchema=JSON.stringify({resume:result.resume,role:result.role,sectionOrder:result.sectionOrder,sectionTitles:result.sectionTitles,hiddenSections:result.hiddenSections,customSections:result.customSections});
    if(!isValidSnapshot(next))throw Error('内容超出平台支持范围；请先保存全部 HTML，检查个人总结长度或照片大小。');
    const versions=clone(savedVersions);
    if(hasResumeContent())versions.unshift({id:crypto.randomUUID(),name:'新版编辑前自动备份',created:new Date().toISOString(),status:'待投递',snapshot:old});
    // Persist atomically before updating the active in-memory workspace.
    localStorage.setItem('lvzheng-workspace-v1',JSON.stringify({state:next,versions}));
    replaceSavedVersions(versions);replaceResumeState(next);resetSuggestions({});syncFields();commitState();
    api.flush();api.notify('已保存到平台，可返回 AI / 岗位工作台；原简历已自动备份');
  }catch(e){api.notify('保存未完成：'+e.message+'；可先保存全部 HTML 备份');}
}
function loadFromPlatform() {
  requestConfirm('载入平台当前简历','会替换新版编辑器的当前草稿；三个存档箱保留。可先将草稿存入任一箱。',()=>{
    loadCurrent(frame.contentWindow.ResumeWorkshop);
    frame.contentWindow.ResumeWorkshop.notify('已载入平台当前简历');
  });
}
export async function openWorkshop(options={}) {
  try {
    if(!frame){
      frame=document.createElement('iframe');frame.id='resumeWorkshopFrame';frame.title='个人简历制作平台 · 直接编辑';frame.hidden=true;
      ready=new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('编辑器加载超时，请刷新重试')),20000);
        frame.onload=()=>{clearTimeout(timer);frame.contentWindow.ResumeWorkshop?resolve():reject(Error('编辑器未能初始化'));};
        frame.onerror=()=>{clearTimeout(timer);reject(Error('编辑器资源加载失败'));};
      });
      frame.src='./workshop/editor.html';document.body.append(frame);
      await ready;
      const api=frame.contentWindow.ResumeWorkshop;
      api.connect({close:()=>{closeWorkshop();showPage('workspacePage');history.replaceState(null,'','#workspace');},home:()=>{closeWorkshop();showPage('homePage');history.replaceState(null,'','#home');},save:saveToPlatform,load:loadFromPlatform});
      if(!api.hasDraft){if(hasResumeContent())loadCurrent(api);else api.sample();}
      else if(!hasResumeContent() && !Object.values(api.read().resume.basicInfo).some(Boolean) && !api.read().resume.education.length && !api.read().resume.internships.length && !api.read().resume.projects.length)api.sample();
    }
    await ready;
    if(options.sample)frame.contentWindow.ResumeWorkshop.sample();
    previousHash=location.hash==='#workshop'?'#home':location.hash;
    frame.hidden=false;document.body.classList.add('workshop-open');history.replaceState(null,'','#workshop');
    frame.contentWindow.ResumeWorkshop.layout();
  }catch(e){frame?.remove();frame=null;document.body.classList.remove('workshop-open');toast(e.message);}
}

const style=document.createElement('style');style.textContent=`#resumeWorkshopFrame{position:fixed;inset:0;width:100vw;max-width:100vw;min-width:0;height:100dvh;border:0;background:#e9eef2;z-index:300}#resumeWorkshopFrame[hidden]{display:none}.workshop-open{overflow:hidden}.workshop-open .startup-data-warning{display:none}.workshop-open dialog[open]{z-index:400}.workshop-open #toast{z-index:500}`;document.head.append(style);
// Existing platform confirmation dialogs must appear above the editor.
document.addEventListener('click',e=>{if(e.target.closest('[data-workshop]'))openWorkshop();});
document.addEventListener('resume:open-editor',e=>openWorkshop(e.detail || {}));
// The existing editor subpage keeps access to the enhanced editor, without
// adding controls or changing appearance on home/login/dashboard pages.
const actions=document.querySelector('#workspacePage .topbar-actions');
if(actions){const b=document.createElement('button');b.className='button primary';b.dataset.workshop='';b.textContent='简历编辑';actions.prepend(b);}
if(location.hash==='#workshop')openWorkshop();
