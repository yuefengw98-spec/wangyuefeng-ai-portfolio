import { resumeState, savedVersions } from "./state.js";
import { hasResumeContent } from "./resume-data.js";
import { toast, runUserAction } from "./ui.js";

const AUTH_KEY = "resume-agent-demo-user-v1";
export function currentUser() {
  try {
    const user = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
    return user && typeof user.name === "string" && typeof user.email === "string" ? user : null;
  } catch { return null; }
}
function setCurrentUser(user) {
  // 本地体验只保存身份，不保存密码；正式认证可替换此边界。
  localStorage.setItem(AUTH_KEY, JSON.stringify(user));
}
export function showPage(page) {
  for (const id of ["homePage", "authPage", "dashboardPage", "workspacePage"])
    document.getElementById(id).hidden = id !== page;
  window.scrollTo(0, 0);
}
export function showAuth(tab = "login") {
  showPage("authPage");
  history.replaceState(null, "", `#${tab}`);
  document.getElementById("loginPane").hidden = tab !== "login";
  document.getElementById("signupPane").hidden = tab !== "signup";
  document.querySelectorAll("[data-auth-tab]").forEach(button => button.classList.toggle("active", button.dataset.authTab === tab));
}
function showHome() { showPage("homePage"); history.replaceState(null, "", "#home"); }
function showDashboard() {
  const user = currentUser();
  if (!user) return showAuth();
  for (const [id, value] of [["dashUserName", user.name], ["dashGreetingName", user.name], ["dashUserEmail", user.email], ["dashAvatar", user.name.slice(0, 1).toUpperCase()]])
    document.getElementById(id).textContent = value;
  const hasCurrentResume = hasResumeContent();
  document.getElementById("dashResumeCount").textContent = (hasCurrentResume ? 1 : 0) + savedVersions.length;
  document.getElementById("dashOpenEditor").hidden = !hasCurrentResume;
  showPage("dashboardPage");
  history.replaceState(null, "", "#dashboard");
}
export function initializeAccountPages({ enter, openImport, openWorkspaceListDialog }) {
  const listen = (id, callback) => document.getElementById(id).addEventListener("click", callback);
  document.querySelectorAll("[data-enter]").forEach(button => button.addEventListener("click", () => currentUser() ? showDashboard() : showAuth()));
  document.querySelectorAll("[data-auth-tab]").forEach(button => button.addEventListener("click", () => showAuth(button.dataset.authTab)));
  document.querySelectorAll("[data-toggle-password]").forEach(button => button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.togglePassword);
    input.type = input.type === "password" ? "text" : "password";
    button.textContent = input.type === "password" ? "显示" : "隐藏";
  }));
  for (const kind of ["login", "signup"]) document.getElementById(`${kind}Form`).addEventListener("submit", event => {
    event.preventDefault();
    runUserAction(() => {
      const email = document.getElementById(`${kind}Email`).value.trim();
      const password = document.getElementById(`${kind}Password`).value;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 6) throw Error("请填写有效邮箱和至少 6 位密码。");
      const name = kind === "signup" ? document.getElementById("signupName").value.trim() : email.split("@")[0];
      setCurrentUser({ name: name || "用户", email });
      document.getElementById(`${kind}Password`).value = "";
      showDashboard();
    });
  });
  listen("authBack", showHome); listen("backHome", showHome); listen("backDashboard", showDashboard);
  listen("logoutButton", () => { localStorage.removeItem(AUTH_KEY); showHome(); });
  listen("demoLogin", () => { setCurrentUser({name:"演示用户",email:"demo@resume.ai",demo:true}); showDashboard(); });
  listen("homeDemo", () => { if (!currentUser()) setCurrentUser({name:"演示用户",email:"demo@resume.ai",demo:true}); showDashboard(); });
  for (const id of ["dashUpload", "quickUpload"])
    listen(id, () => { enter(); openImport(); });
  for (const id of ["dashStart", "dashNewResume", "dashAddCard"]) listen(id, () => document.dispatchEvent(new CustomEvent("resume:open-editor",{detail:{sample:true}})));
  for (const id of ["dashOpenEditor", "dashMyResumes", "tipEditor"]) listen(id, () => document.dispatchEvent(new CustomEvent("resume:open-editor")));
  listen("quickOptimize", () => enter());
  listen("dashDemo", () => document.dispatchEvent(new CustomEvent("resume:open-editor",{detail:{sample:true}})));
  listen("dashMatch", () => { enter(); document.getElementById("targetDetails").open = true; document.getElementById("roleInput").focus(); });
  listen("dashTemplates", () => { enter(); document.getElementById("templateSelect").focus(); });
  listen("dashViewAll", () => { enter(); openWorkspaceListDialog("resumes"); });
  listen("dashApplications", () => { enter(); openWorkspaceListDialog("applications"); });
  listen("dashInterview", () => { enter(); openWorkspaceListDialog("interview"); });
  listen("dashAccount", () => toast("本地账户：" + currentUser().email));
}
