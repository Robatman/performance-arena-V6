// @ts-nocheck
import { useState, useEffect } from "react";
import ExcelUpload from "./components/ExcelUpload";
import ReferralsPanel from "./components/ReferralsPanel";
import OperationsDashboard from "./components/OperationsDashboard";
import RiddleTask from "./components/RiddleTask";
import Activities, { ActivityBubbles, ActivityDashboardCard } from "./components/Activities";
import { pageAll } from "./pageAll";
import CoachUsageBoard from "./components/CoachUsageBoard";
import { buildSeasonArchive } from "./seasonArchive";
import { calcScoreCoins, inSeason, spentCoins, usedRedemptions, extraRedemptions } from "./coinsCalc";
import { claimStock as claimStockRaw, releaseStock as releaseStockRaw, applyStockEdit as applyStockEditRaw } from "./stockClaim";
import { KPI_FULL, KPI_WEEK_MAX, kpiMid, weekTone, CATEGORY_GATES, unlockedCategory, MAX_REDEMPTIONS, STREAK_BONUS, STREAK_MIN_PTS, streakProgress } from "./kpiPoints";
import { compareWeeks } from "./kpiPoints";
import CoachingSessions from "./components/CoachingSessions";
import StaffStore from "./components/StaffStore";
import StaffPointsReport from "./components/StaffPointsReport";
import GeneralReport from "./components/GeneralReport";
import StaffActivitiesPanel from "./components/StaffActivitiesPanel";

const SUPABASE_URL = "https://dxwjjptjyhiitejupvaq.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR4d2pqcHRqeWhpaXRlanVwdmFxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY5ODgwMjEsImV4cCI6MjA5MjU2NDAyMX0.UgQDse6To0oe49llGDC7e9jYO1_bR6gxk-YcE6h7Bn8";

async function sbFetch(path, options: any = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      Prefer: options.prefer || "return=representation",
      ...options.headers,
    },
    ...options,
  });
  if (!res.ok) { const err = await res.text(); throw new Error(err); }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// Lee TODAS las filas por páginas (la API devuelve máx. 1,000 por consulta). `path` debe traer order estable.
const sbAll = (path) => pageAll(sbFetch, path);

const db = {
  getUsers: () => sbFetch("profiles?select=*&order=full_name.asc"),
  login: (u) => sbFetch(`profiles?username=eq.${encodeURIComponent(u)}&select=*`),
  createUser: (d) => sbFetch("profiles", { method: "POST", body: JSON.stringify(d) }),
  updateUser: (id, d) => sbFetch(`profiles?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(d), prefer: "return=representation" }),
  getNotifs: (uid) => sbFetch(`notifications?recipient_id=eq.${uid}&order=created_at.desc`),
  createNotif: (d) => sbFetch("notifications", { method: "POST", body: JSON.stringify(d) }),
  markNotifRead: (id) => sbFetch(`notifications?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ is_read: true }) }),
  markAllNotifsRead: (uid) => sbFetch(`notifications?recipient_id=eq.${uid}`, { method: "PATCH", body: JSON.stringify({ is_read: true }) }),
  createKudo: (d) => sbFetch("kudos_log", { method: "POST", body: JSON.stringify(d) }),
  getPrizes: () => sbFetch("reward_catalog?is_active=eq.true&order=points_cost.asc"),
  updatePrize: (id, d) => sbFetch(`reward_catalog?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(d) }),
  createPrize: (d) => sbFetch("reward_catalog", { method: "POST", body: JSON.stringify(d) }),
  createRedemption: (d) => sbFetch("reward_redemptions", { method: "POST", body: JSON.stringify(d) }),
  getBulletin: () => sbFetch("weekly_bulletin?order=created_at.desc&limit=1"),
  upsertBulletin: (week, activities, publishedBy) => sbFetch("weekly_bulletin", {
    method:"POST",
    prefer:"resolution=merge-duplicates,return=representation",
    headers:{"on-conflict":"week"},
    body:JSON.stringify({week, activities, published_by:publishedBy, updated_at:new Date().toISOString()})
  }),
  clearBulletin: (id) => sbFetch(`weekly_bulletin?id=eq.${id}`, {method:"PATCH", body:JSON.stringify({activities:[]})}),
  getReservations: () => sbAll("reward_redemptions?select=reward_id&status=in.(pending,approved)&order=id.asc"),
  getMyRedemptions: (uid) => sbFetch(`reward_redemptions?user_id=eq.${uid}&select=*&order=redeemed_at.desc`),
  getAllRedemptions: () => sbFetch(`reward_redemptions?select=*&order=redeemed_at.desc&limit=5000`),
  // Temporada / canjes extra / accesos (tablas de sql/2026-10-19_categorias_historico.sql;
  // si aún no existen, devuelven vacío y la app sigue funcionando)
  getSeasonStart: async () => { const r = await sbFetch("season_log?select=started_at&order=started_at.desc&limit=1").catch(() => []); return Array.isArray(r) && r[0] ? r[0].started_at : null; },
  getMyUnlocks: (gid) => sbFetch(`redemption_unlocks?game_id=eq.${encodeURIComponent(gid)}&select=extra,created_at`).catch(() => []),
  logLogin: (d) => sbFetch("app_logins", { method: "POST", prefer: "return=minimal", body: JSON.stringify(d) }).catch(() => null),
  // Weekly metrics
  getWeeklyMetrics: (gameId) => sbFetch(`weekly_metrics?game_id=eq.${encodeURIComponent(gameId)}&select=*&order=week.asc`),
  getAllWeeklyMetrics: () => sbFetch(`weekly_metrics?select=*&order=game_id.asc`),
  getAllWeeks: () => sbFetch(`weekly_metrics?select=week&order=week.desc`),
  // App config (for trimester reset)
  getConfig: (key) => sbFetch(`app_config?key=eq.${key}&select=*`),
  setConfig: (key, val) => sbFetch(`app_config?key=eq.${key}`, { method: "PATCH", body: JSON.stringify({ value: val }), prefer: "return=representation" }),
  // Riddle/Task counts for max calculation
  getRiddlesMonth: () => sbFetch(`riddles?select=id,created_at&order=created_at.desc`),
  getTasksMonth: () => sbFetch(`tasks?select=id,created_at&order=created_at.desc`),
  // Agent riddle/task completions
  getAgentRiddleAnswers: (gameId) => sbFetch(`agent_riddle_answers?game_id=eq.${encodeURIComponent(gameId)}&select=*`),
  getAgentTaskSubmissions: (gameId) => sbFetch(`agent_task_submissions?game_id=eq.${encodeURIComponent(gameId)}&select=*`),
  // Bonus extraordinarios (coin_bonuses) se mezclan como registros aprobados
  // para que calcScoreCoins los sume igual que a las actividades.
  getAgentActivityRegistrations: async (gameId) => {
    const [regs, bonuses] = await Promise.all([
      sbFetch(`activity_registrations?game_id=eq.${encodeURIComponent(gameId)}&select=*`),
      sbFetch(`coin_bonuses?game_id=eq.${encodeURIComponent(gameId)}&select=id,coins`).catch(() => []),
    ]);
    return [...(regs || []), ...(bonuses || []).map(b => ({ id: `bonus-${b.id}`, status: "approved", points_awarded: b.coins, is_bonus: true }))];
  },
};

const staffDb = {
  login: (u) => sbFetch(`staff_profiles?game_id=eq.${encodeURIComponent(u)}&select=*`),
  getAll: () => sbFetch("staff_profiles?select=*&order=full_name.asc"),
  getMonthPoints: () => sbFetch("staff_points_log?select=staff_game_id,points&status=eq.approved&order=created_at.desc&limit=5000").catch(()=>[]),
  create: (d) => sbFetch("staff_profiles", { method: "POST", body: JSON.stringify(d) }),
  update: (id, d) => sbFetch(`staff_profiles?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(d), prefer: "return=representation" }),
  getKudos: (id) => sbFetch(`staff_kudos?recipient_id=eq.${id}&order=created_at.desc`),
  getAllPendingKudos: () => sbFetch(`staff_kudos?status=eq.pending&order=created_at.desc`),
  createKudo: (d) => sbFetch("staff_kudos", { method: "POST", body: JSON.stringify(d) }),
  updateKudo: (id, d) => sbFetch(`staff_kudos?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(d) }),
  getInnovations: (id) => sbFetch(`staff_innovation_submissions?staff_id=eq.${id}&order=created_at.desc`),
  getAllInnovations: () => sbFetch(`staff_innovation_submissions?order=created_at.desc`),
  createInnovation: (d) => sbFetch("staff_innovation_submissions", { method: "POST", body: JSON.stringify(d) }),
  updateInnovation: (id, d) => sbFetch(`staff_innovation_submissions?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(d) }),
  getMetrics: (role, id) => {
    const table = { team_coach:"staff_metrics_team_coach", quality_coach:"staff_metrics_quality_coach", training_coach:"staff_metrics_training_coach", manager:"staff_metrics_manager", training_manager:"staff_metrics_training_manager" }[role];
    return table ? sbFetch(`${table}?staff_id=eq.${id}&order=week_start.desc&limit=8`) : Promise.resolve([]);
  },
  getPoints: (id) => sbFetch(`staff_points?staff_id=eq.${id}&select=*`),
  getBadges: (id) => sbFetch(`staff_badges?staff_id=eq.${id}&order=earned_at.desc`),
};

// ─── SCORE / COINS / LEVEL ENGINE ────────────────────────────────────────────
// Score  = QA + AHT + Attendance + Riddles(approved) + Tasks(approved)   → determines monthly level
// Coins  = Score + Kudos + Referrals                                       → spendable in store
// Max    = (weeks × 15) + (riddles_this_month × 2) + (tasks_this_month × 2)
// Level  = 100% → 4 | ≥90% → 3 | ≥80% → 2 | <80% → 1

export function calcMaxScore(weekCount, riddleCount, taskCount) {
  return (weekCount * KPI_WEEK_MAX) + (riddleCount * 2) + (taskCount * 2);
}

// ─── CARTERA: coins ganados / saldo / canjes del trimestre ────────────────────
// "Ganados" = todo lo que el agente ha sumado en la temporada (no baja al gastar)
// y decide qué categorías de premios se abren. "Saldo" = ganados − canjes de la
// temporada. Los canjes de temporadas anteriores se conservan como historial pero
// ya no restan (la temporada empieza en la última fila de season_log).
// Quién entró y cuándo (tabla app_logins). Nunca bloquea el login si falla.
export const logAccess = (type, p) => db.logLogin({
  user_type: type,
  game_id: p.game_id || p.username || null,
  user_name: p.full_name || p.username || null,
  user_agent: (typeof navigator !== "undefined" ? navigator.userAgent : "").slice(0, 200),
});
const claimStock = (prizeId) => claimStockRaw(sbFetch, prizeId);
const releaseStock = (prizeId) => releaseStockRaw(sbFetch, prizeId);
const applyStockEdit = (prizeId, before, after) => applyStockEditRaw(sbFetch, prizeId, before, after);



// ─── COLORS ──────────────────────────────────────────────────────────────────
const C = {
  blue:"#1a1aff",blueDk:"#0d0db3",blueLt:"#4d4dff",red:"#e8282a",redLt:"#ff5a5c",
  white:"#fff",bg:"#f0f2ff",bgDk:"#e6e9ff",card:"#fff",text:"#0a0a40",muted:"#6b7280",
  border:"#d1d5f0",green:"#16a34a",greenBg:"#dcfce7",yellow:"#d97706",yellowBg:"#fef9c3",red2:"#fee2e2",purple:"#7c3aed",
  gold:"#f59e0b",
};
const S = {
  bg:"#0f1117",bgCard:"#1a1d27",border:"#2a2d3e",text:"#e8eaf6",muted:"#8b8fa8",
  accent:"#6366f1",accentDk:"#4f46e5",green:"#22c55e",red:"#ef4444",yellow:"#f59e0b",purple:"#a855f7",
};

const DEFAULT_SHOP=[
  {id:"h1",type:"hair",label:"Mohawk",emoji:"💈",pts:50},{id:"h2",type:"hair",label:"Afro Dorado",emoji:"🌟",pts:80},
  {id:"h3",type:"hair",label:"Trenzas",emoji:"🌺",pts:60},{id:"h4",type:"hair",label:"Puas",emoji:"⚡",pts:45},
  {id:"h5",type:"hair",label:"Ondas",emoji:"🌊",pts:55},{id:"h6",type:"hair",label:"Sombrero Mago",emoji:"🎩",pts:90},
  {id:"h7",type:"hair",label:"Gorro Polar",emoji:"🧢",pts:35},{id:"h8",type:"hair",label:"Casco Vikingo",emoji:"⛑️",pts:120},
  {id:"a1",type:"accessory",label:"Lentes Ray",emoji:"🕶️",pts:40},{id:"a2",type:"accessory",label:"Corona",emoji:"👑",pts:150},
  {id:"a3",type:"accessory",label:"Headset",emoji:"🎧",pts:70},{id:"a4",type:"accessory",label:"Monoculo",emoji:"🧐",pts:65},
  {id:"a5",type:"accessory",label:"Mascara Neon",emoji:"🎭",pts:100},{id:"a6",type:"accessory",label:"Collar Estrella",emoji:"⭐",pts:80},
  {id:"a7",type:"accessory",label:"Audif Gaming",emoji:"🎮",pts:95},{id:"a8",type:"accessory",label:"Diamante",emoji:"💎",pts:200},
  {id:"o1",type:"outfit",label:"Traje Elite",emoji:"🤵",pts:200},{id:"o2",type:"outfit",label:"Jersey Rojo",emoji:"👕",pts:90},
  {id:"o3",type:"outfit",label:"Hoodie Neon",emoji:"🧥",pts:120},{id:"o4",type:"outfit",label:"Camisa Pro",emoji:"👔",pts:100},
  {id:"o5",type:"outfit",label:"Bata Cientif",emoji:"🥼",pts:110},{id:"o6",type:"outfit",label:"Capa Heroe",emoji:"🦸",pts:180},
  {id:"o7",type:"outfit",label:"Uniforme Gala",emoji:"🎖️",pts:160},{id:"o8",type:"outfit",label:"Traje Espacial",emoji:"🚀",pts:250},
  {id:"g1",type:"background",label:"Galaxia",emoji:"🌌",pts:80},{id:"g2",type:"background",label:"Fuego",emoji:"🔥",pts:60},
  {id:"g3",type:"background",label:"Diamante",emoji:"💎",pts:180},{id:"g4",type:"background",label:"Confeti",emoji:"🎊",pts:45},
  {id:"g5",type:"background",label:"Aurora",emoji:"🌈",pts:130},{id:"g6",type:"background",label:"Ciudad Noche",emoji:"🌃",pts:110},
  {id:"g7",type:"background",label:"Oceano Deep",emoji:"🌊",pts:95},{id:"g8",type:"background",label:"Volcan",emoji:"🌋",pts:140},
];
const BASES=[{id:"b1",emoji:"😊",label:"Sonriente"},{id:"b2",emoji:"😎",label:"Cool"},{id:"b3",emoji:"🤩",label:"Estrella"},{id:"b4",emoji:"🧑",label:"Neutral"},{id:"b5",emoji:"😄",label:"Alegre"},{id:"b6",emoji:"🥳",label:"Fiesta"}];
const DEFAULT_METRICS=[{id:"qa",name:"QA Score",type:"kpi",max:5,active:true,desc:">meta=5, =meta=2, <meta=0"},{id:"aht",name:"AHT",type:"kpi",max:5,active:true,desc:"<meta=5, =meta=2, >meta=0"},{id:"att",name:"Attendance",type:"special",max:5,active:true,desc:"Perfect=5, 1 tarde=2, falta/2tard=0"},{id:"rdl",name:"Riddle",type:"activity",max:2,active:true,desc:"2pts por riddle aprobado"},{id:"tsk",name:"Task",type:"activity",max:2,active:true,desc:"2pts por task aprobada"},{id:"kdo",name:"Kudos",type:"social",max:999,active:true,desc:"1 kudo=1 coin, 1 gold=5 coins"},{id:"ref",name:"Referidos",type:"social",max:999,active:true,desc:"Enviado=1 coin, aprobado=5 coins total"}];
const STAFF_ROLES={team_coach:"Team Coach",quality_coach:"Quality Coach",training_coach:"Training Coach",manager:"Manager",training_manager:"Training Manager",superadmin:"Super Admin"};
const ROLE_EMOJI={team_coach:"🎯",quality_coach:"🔍",training_coach:"🎓",manager:"👔",training_manager:"📚",superadmin:"⚡"};
// Screens an admin can individually show/hide per staff member. "report" and
// "admin" are superadmin-only regardless (never listed here) so this can only
// ever narrow what a role would already see, never grant more than the role
// allows — a null/missing navPermissions means "no restriction, use role default".
const STAFF_NAV_ITEMS=[{id:"dashboard",label:"Home"},{id:"leaderboard",label:"Rankings"},{id:"kudos",label:"Kudos"},{id:"innovation",label:"Projects"},{id:"sessions",label:"Sessions"},{id:"activities",label:"Actividades"},{id:"staffnotifs",label:"Avisos"},{id:"store",label:"Tienda"},{id:"profile",label:"Profile"}];
const INNOVATION_CATS={ai_project:{label:"AI Project",emoji:"🤖",pts:15,adminOnly:true},process_improvement:{label:"Process Improvement",emoji:"💡",pts:10,adminOnly:false},initiative:{label:"Initiative",emoji:"🚀",pts:8,adminOnly:false},floor_support:{label:"Floor Support",emoji:"🎓",pts:5,adminOnly:false},mentorship:{label:"Mentorship",emoji:"🤝",pts:5,adminOnly:false}};


function adaptProfile(p){return{id:p.id,name:p.full_name,username:p.username,password_hash:p.password_hash,role:p.role==="usuario"?"user":p.role,project:p.team||"",active:p.is_active,avatar:p.avatar_accessories||{base:"b1",hair:null,accessory:null,outfit:null,background:null},level:p.monthly_level||p.level||1,puzzlePieces:(p.puzzle_pieces||[]).length,perfectMonths:p.perfect_months||0,kudos:p.kudos||0,goldKudos:p.gold_kudos||0,gold_kudos:p.gold_kudos||0,referrals:p.referrals||[],weekly_perf:p.weekly_perf||[],weeklyPerf:p.weekly_perf||[],riddle_completed:p.riddle_completed||0,riddleCompleted:p.riddle_completed||0,task_completed:p.task_completed||0,taskCompleted:p.task_completed||0,monthsHistory:p.months_history||[],ownedItems:p.owned_items||[],rewards:p.rewards||[],game_id:p.game_id||"",needsPwChange:p.needs_pw_change||false,tempPw:p.temp_pw||null,kudosLog:p.kudos_log||[],points_total:p.points_total||0,coins:p.coins||0,monthly_level:p.monthly_level||1,coach_id:p.coach_id||"",qa_coach:p.qa_coach||"",appType:"agents",consecutive_weeks_on_target:p.consecutive_weeks_on_target||0,weeks_at_elite:p.weeks_at_elite||0,level_history:p.level_history||[]};}
function adaptStaffProfile(p){return{id:p.id,gameId:p.game_id||"",username:p.username,name:p.full_name||p.username||"",password_hash:p.password_hash,role:p.role,project:(p.project||"").trim(),managerId:p.manager_id,active:p.is_active,needsPwChange:p.needs_pw_change||false,tempPw:p.temp_pw||null,avatar:p.avatar_accessories||{base:"b1",hair:null,accessory:null,outfit:null,background:null},ownedItems:p.owned_items||[],coins:p.coins||0,level:p.level||1,navPermissions:p.nav_permissions||null,appType:"staff"};}

// ─── UI ATOMS ─────────────────────────────────────────────────────────────────
function Av({av,sz=80,shop}){const items=shop||DEFAULT_SHOP;const base=BASES.find(b=>b.id===(av?.base||"b1"));const hair=items.find(i=>i.id===av?.hair);const acc=items.find(i=>i.id===av?.accessory);const out=items.find(i=>i.id===av?.outfit);const bg=items.find(i=>i.id===av?.background);const bm={g1:"linear-gradient(135deg,#0a0a40,#1a1aff)",g2:"linear-gradient(135deg,#ff6b35,#f00)",g3:"linear-gradient(135deg,#00d4ff,#0057ff)",g4:"linear-gradient(135deg,#ff9ff3,#ffd700)",g5:"linear-gradient(135deg,#22c55e,#0ea5e9)",g6:"linear-gradient(135deg,#1e1b4b,#f59e0b)",g7:"linear-gradient(135deg,#0369a1,#06b6d4)",g8:"linear-gradient(135deg,#7f1d1d,#f97316)"};const bgs=bg?(bm[bg.id]||`linear-gradient(135deg,${C.bg},${C.bgDk})`):(`linear-gradient(135deg,${C.bg},${C.bgDk})`);return(<div style={{width:sz,height:sz,borderRadius:"50%",background:bgs,display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",overflow:"hidden",flexShrink:0,position:"relative",border:`2.5px solid ${C.blue}`,boxShadow:`0 0 0 1px ${C.border}`}}>{out&&<div style={{position:"absolute",bottom:0,left:0,right:0,height:"40%",display:"flex",alignItems:"center",justifyContent:"center",fontSize:sz*0.22}}>{out.emoji}</div>}<div style={{fontSize:sz*0.42,lineHeight:1,zIndex:2}}>{base?.emoji||"😊"}</div>{hair&&<div style={{position:"absolute",top:-2,fontSize:sz*0.26,zIndex:3}}>{hair.emoji}</div>}{acc&&<div style={{position:"absolute",top:"28%",right:"5%",fontSize:sz*0.22,zIndex:4}}>{acc.emoji}</div>}</div>);}
const Card=({children,style={},onClick,...rest})=><div {...rest} onClick={onClick} style={{background:C.card,border:`1.5px solid ${C.border}`,borderRadius:16,padding:18,boxShadow:"0 2px 12px rgba(26,26,255,0.07)",...style,cursor:onClick?"pointer":undefined}}>{children}</div>;
const SCard=({children,style={},onClick})=><div onClick={onClick} style={{background:S.bgCard,border:`1px solid ${S.border}`,borderRadius:14,padding:16,...style,cursor:onClick?"pointer":undefined}}>{children}</div>;
const Btn=({children,onClick,color=C.blue,disabled,style={},sm})=><button onClick={onClick} disabled={disabled} style={{background:disabled?"#c5cae9":color,color:"#fff",border:"none",borderRadius:sm?7:10,padding:sm?"5px 12px":"11px 20px",fontWeight:800,fontSize:sm?12:14,cursor:disabled?"not-allowed":"pointer",boxShadow:disabled?"none":`0 3px 10px ${color}44`,fontFamily:"inherit",transition:"all 0.15s",...style}}>{children}</button>;
const SBtn=({children,onClick,color=S.accent,disabled,style={},sm})=><button onClick={onClick} disabled={disabled} style={{background:disabled?S.border:color,color:"#fff",border:"none",borderRadius:sm?6:9,padding:sm?"5px 12px":"10px 18px",fontWeight:700,fontSize:sm?11:13,cursor:disabled?"not-allowed":"pointer",fontFamily:"inherit",transition:"all 0.15s",...style}}>{children}</button>;
const Bar=({val,max,color=C.blue,h=8})=>{const p=Math.min((val/Math.max(max,1))*100,100);return <div style={{background:"#e8eaf6",borderRadius:h,overflow:"hidden",height:h}}><div style={{width:p+"%",height:"100%",background:color,borderRadius:h,transition:"width 0.9s cubic-bezier(.34,1.56,.64,1)"}}/></div>;};
const SBar=({val,max,color=S.accent,h=6})=>{const p=Math.min((val/Math.max(max,1))*100,100);return <div style={{background:S.border,borderRadius:h,overflow:"hidden",height:h}}><div style={{width:p+"%",height:"100%",background:color,borderRadius:h,transition:"width 0.9s ease"}}/></div>;};
const Tag=({children,color=C.blue})=><span style={{padding:"2px 8px",borderRadius:6,background:`${color}18`,color,fontSize:11,fontWeight:700}}>{children}</span>;
const STag=({children,color=S.accent})=><span style={{padding:"2px 8px",borderRadius:5,background:`${color}22`,color,fontSize:10,fontWeight:700,letterSpacing:0.5}}>{children}</span>;
const Logo=({sz=32})=><div style={{width:sz,height:sz,borderRadius:"50%",background:`conic-gradient(${C.blue} 0deg 270deg,${C.red} 270deg 360deg)`,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><div style={{width:"52%",height:"52%",borderRadius:"50%",background:C.bg}}/></div>;
const StaffLogo=({sz=32})=><div style={{width:sz,height:sz,borderRadius:10,background:`linear-gradient(135deg,${S.accent},${S.purple})`,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:sz*0.5}}>⚡</div>;

// ─── SCORE BREAKDOWN PILL ─────────────────────────────────────────────────────
function ScorePill({label,val,color,icon}){
  return(
    <div style={{flex:1,background:`${color}10`,border:`1px solid ${color}30`,borderRadius:12,padding:"10px 8px",textAlign:"center"}}>
      <div style={{fontSize:18,marginBottom:2}}>{icon}</div>
      <div style={{color,fontWeight:900,fontSize:18,lineHeight:1}}>{val}</div>
      <div style={{color:C.muted,fontSize:9,marginTop:3,letterSpacing:0.5}}>{label}</div>
    </div>
  );
}

// ─── TARJETA DE COINS (sustituye a la de niveles) ────────────────────────────
function CoinsProgressCard({wallet,onClick,expanded=false}){
  const {earned=0,balance=0,used=0,limit=MAX_REDEMPTIONS,streak}=wallet||{};
  const cat=unlockedCategory(earned);
  const nextGate=cat===1?CATEGORY_GATES[2]:cat===2?CATEGORY_GATES[3]:null;
  const prevGate=cat===1?0:cat===2?CATEGORY_GATES[2]:CATEGORY_GATES[3];
  const pct=nextGate?Math.max(0,Math.min(100,Math.round(((earned-prevGate)/(nextGate-prevGate))*100))):100;
  const run=streak?.current||0;
  return(
    <Card onClick={onClick} style={{marginBottom:12,background:`linear-gradient(135deg,${C.blue} 0%,${C.blueDk} 60%,${C.red} 100%)`,border:"none",color:"#fff"}}>
      <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:12,gap:10}}>
        <div>
          <div style={{fontSize:11,fontWeight:700,letterSpacing:2,color:"rgba(255,255,255,0.6)"}}>TUS COINS</div>
          <div style={{color:"#fde68a",fontWeight:900,fontSize:34,lineHeight:1.1}}>🪙 {balance}</div>
          <div style={{color:"rgba(255,255,255,0.65)",fontSize:11}}>para gastar en la tienda</div>
        </div>
        <div style={{textAlign:"right"}}>
          <div style={{color:"rgba(255,255,255,0.6)",fontSize:10,letterSpacing:1}}>GANADOS ESTE TRIMESTRE</div>
          <div style={{color:"#fff",fontWeight:900,fontSize:22,lineHeight:1.1}}>{earned}</div>
          <div style={{color:"rgba(255,255,255,0.65)",fontSize:11}}>Premios hasta Categoría {cat}</div>
        </div>
      </div>
      {nextGate?(
        <div style={{marginBottom:10}}>
          <div style={{display:"flex",justifyContent:"space-between",color:"rgba(255,255,255,0.8)",fontSize:11,fontWeight:700,marginBottom:5,gap:8}}>
            <span>Categoría {cat+1} se abre con {nextGate} ganados</span><span style={{whiteSpace:"nowrap"}}>faltan {Math.max(0,nextGate-earned)}</span>
          </div>
          <div style={{background:"rgba(255,255,255,0.2)",borderRadius:6,height:8,overflow:"hidden"}}><div style={{width:pct+"%",height:"100%",background:"#fde68a",borderRadius:6}}/></div>
        </div>
      ):(
        <div style={{color:"#fde68a",fontSize:12,fontWeight:700,marginBottom:10}}>🏆 Tienes abiertas las 3 categorías de premios</div>
      )}
      <div style={{background:"rgba(255,255,255,0.12)",borderRadius:10,padding:"8px 12px",marginBottom:8}}>
        <div style={{color:"#fde68a",fontSize:12,fontWeight:800}}>🔥 Racha: {run}/{STREAK_BONUS.weeks} semanas seguidas en meta → +{STREAK_BONUS.coins} coins</div>
        <div style={{display:"flex",gap:5,alignItems:"center",marginTop:6}}>
          {Array.from({length:STREAK_BONUS.weeks}).map((_,i)=>(
            <div key={i} style={{width:i<run?18:14,height:i<run?18:14,borderRadius:"50%",background:i<run?"#fde68a":"rgba(255,255,255,0.2)",border:i<run?"none":"1.5px solid rgba(255,255,255,0.3)"}}/>
          ))}
          <span style={{color:"rgba(255,255,255,0.6)",fontSize:10,marginLeft:6}}>En meta = {STREAK_MIN_PTS}+ de {KPI_WEEK_MAX} puntos en la semana · bonos ganados: {streak?.blocks||0}</span>
        </div>
      </div>
      <div style={{color:"rgba(255,255,255,0.7)",fontSize:11,fontWeight:700}}>🛍️ Canjes del trimestre: {used}/{limit}</div>
      {onClick&&(
        <div style={{textAlign:"center",marginTop:8,color:"rgba(255,255,255,0.55)",fontSize:11,fontWeight:700}}>
          {expanded?"▴ Ocultar detalle":"▾ Ver por qué"}
        </div>
      )}
    </Card>
  );
}

// ─── WEEK DETAIL CARD — "why did I go up/down" ──────────────────────────────
// Replaces the old ScoreBreakdownCard: agents no longer see a raw "Score"
// number mixed with "Coins" (two currencies that only confused the main
// screen). Instead, tapping the level card reveals the real reason behind
// this week's result — QA/AHT/Attendance vs. their actual goals, the data
// ExcelUpload already captures (qa_pct/qa_goal/aht/aht_goal/attendance_status)
// but that never reached the agent's own screen before.
function fmtAht(sec){
  if(sec===null||sec===undefined) return "—";
  const m=Math.floor(sec/60), s=Math.round(sec%60);
  return `${m}:${String(s).padStart(2,"0")}`;
}

function MetricRow({icon,label,note,pts,excused,max}){
  const ok=pts===max, warn=pts===kpiMid(max);
  // An excused week (vacation/MSL/skip) freezes the counters at 0 by design —
  // that's not a failure, so it must never read as one.
  const statusIcon=excused?"➖":ok?"✅":warn?"⚠️":"❌";
  return(
    <div style={{display:"flex",alignItems:"center",gap:10,padding:"9px 0",borderBottom:`1px solid ${C.border}`}}>
      <span style={{fontSize:16,width:22}}>{icon}</span>
      <div style={{flex:1}}>
        <div style={{color:C.text,fontWeight:700,fontSize:13}}>{label}</div>
        <div style={{color:C.muted,fontSize:11}}>{note}</div>
      </div>
      <span style={{fontSize:15}}>{statusIcon}</span>
    </div>
  );
}

function WeekDetailCard({week}){
  if(!week){
    return(
      <Card style={{marginBottom:12,textAlign:"center",padding:24}}>
        <div style={{color:C.muted,fontSize:13}}>Aún no hay una semana evaluada.</div>
      </Card>
    );
  }
  const isExcusedWeek = week.attendance_status==="excused";
  // Excused weeks never get QA/AHT goal data written at all (ExcelUpload skips
  // them entirely), so "no data" and "excused" are the same case here — treat
  // a metric with nothing to compare as excused too, never as a failure.
  const qaExcused = isExcusedWeek || (week.qa_pct==null && week.qa_goal==null);
  const ahtExcused = isExcusedWeek || (week.aht==null && week.aht_goal==null);
  const rows=[
    {icon:"🎯",label:"QA",note:qaExcused?"Sin datos esta semana":`${week.qa_pct??"—"}% (meta ${week.qa_goal??"—"}%)`,pts:week.qa_pts,max:KPI_FULL.qa,excused:qaExcused},
    {icon:"⏱️",label:"AHT",note:ahtExcused?"Sin datos esta semana":`${fmtAht(week.aht)} (meta ${fmtAht(week.aht_goal)})`,pts:week.aht_pts,max:KPI_FULL.aht,excused:ahtExcused},
    {icon:"📅",label:"Attendance",note:
      isExcusedWeek?"Semana excusada":
      week.attendance_status==="perfect"?"Asistencia perfecta":
      week.attendance_status==="late"?`${week.tardies||1} tardanza`:
      `${week.absences||0} falta(s) · ${week.tardies||0} tardanza(s)`,
      pts:week.attendance_pts,max:KPI_FULL.att,excused:isExcusedWeek},
  ];
  const allPerfect=rows.every(r=>r.pts===r.max);
  const weekTotal=rows.reduce((t,r)=>t+(r.pts||0),0);
  const inMeta=!isExcusedWeek&&weekTotal>=STREAK_MIN_PTS;
  const failing=rows.filter(r=>r.pts!==r.max && !r.excused).map(r=>r.label);
  return(
    <Card style={{marginBottom:12}}>
      <div style={{color:C.muted,fontSize:11,letterSpacing:2,marginBottom:6,fontWeight:700}}>POR QUÉ{week.week?` · ${week.week}`:""}</div>
      {rows.map(r=><MetricRow key={r.label} {...r}/>)}
      <div style={{marginTop:12,padding:"10px 12px",borderRadius:10,background:isExcusedWeek?`${C.muted}10`:inMeta?`${C.green}10`:`${C.red}08`,border:`1px solid ${isExcusedWeek?C.muted:inMeta?C.green:C.red}30`}}>
        {isExcusedWeek?(
          <div style={{color:C.muted,fontWeight:700,fontSize:13}}>➖ Semana excusada (vacaciones/incapacidad) — no cuenta a favor ni en contra de tu racha.</div>
        ):inMeta?(
          <div style={{color:C.green,fontWeight:700,fontSize:13}}>🔥 {weekTotal}/{KPI_WEEK_MAX} — semana en meta: suma a tu racha del bono de {STREAK_BONUS.coins} coins.</div>
        ):(
          <div style={{color:C.red,fontWeight:700,fontSize:13}}>{failing.join(" y ")} no llegó a meta esta semana ({weekTotal}/{KPI_WEEK_MAX}; con {STREAK_MIN_PTS} o más suma a tu racha) — coméntalo con tu coach para ver qué ajustar.</div>
        )}
      </div>
    </Card>
  );
}

function Toast({msg,onClose}){useEffect(()=>{if(msg){const t=setTimeout(onClose,3000);return()=>clearTimeout(t);}},[msg]);if(!msg)return null;const err=["error","existe","completa","menos","invalido","minimo","failed"].some(w=>msg.toLowerCase().includes(w));return <div style={{position:"fixed",top:56,left:"50%",transform:"translateX(-50%)",zIndex:9999,background:err?C.red:C.green,color:"#fff",padding:"10px 22px",borderRadius:12,fontWeight:700,fontSize:13,boxShadow:"0 4px 20px rgba(0,0,0,0.25)",whiteSpace:"nowrap",animation:"slideDown 0.3s ease",maxWidth:"90vw",textAlign:"center"}}>{msg}</div>;}

function TempPwModal({user,onSave,dark=false}){const [p1,setP1]=useState("");const [p2,setP2]=useState("");const [err,setErr]=useState("");const save=()=>{if(p1.length<4){setErr(dark?"Minimum 4 characters":"Minimo 4 caracteres");return;}if(p1!==p2){setErr(dark?"Passwords do not match":"Las contrasenas no coinciden");return;}onSave(p1);};const inp={width:"100%",border:`1.5px solid ${dark?S.border:C.border}`,borderRadius:9,padding:"11px 14px",fontSize:14,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:dark?S.bg:C.bg,color:dark?S.text:C.text};return(<div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.85)",zIndex:10000,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}><div style={{background:dark?S.bgCard:C.card,border:`1px solid ${dark?S.border:C.border}`,borderRadius:16,padding:24,width:"100%",maxWidth:380}}><div style={{textAlign:"center",marginBottom:16}}><div style={{fontSize:42,marginBottom:8}}>🔑</div><div style={{color:dark?S.accent:C.blue,fontWeight:800,fontSize:18,marginBottom:6}}>{dark?"Password Change Required":"Cambio de Contrasena"}</div><div style={{color:dark?S.muted:C.muted,fontSize:13}}>{dark?`Hi ${user.name}, please set your new password.`:`Hola ${user.name}, crea tu nueva contrasena.`}</div></div><div style={{marginBottom:12}}><div style={{color:dark?S.muted:C.muted,fontSize:11,marginBottom:4}}>NEW PASSWORD</div><input type="password" value={p1} onChange={e=>setP1(e.target.value)} style={inp}/></div><div style={{marginBottom:16}}><div style={{color:dark?S.muted:C.muted,fontSize:11,marginBottom:4}}>CONFIRM PASSWORD</div><input type="password" value={p2} onChange={e=>setP2(e.target.value)} onKeyDown={e=>e.key==="Enter"&&save()} style={inp}/></div>{err&&<div style={{color:S.red,fontSize:13,marginBottom:10,textAlign:"center",fontWeight:600}}>{err}</div>}{dark?<SBtn onClick={save} style={{width:"100%",padding:12}}>SAVE PASSWORD</SBtn>:<Btn onClick={save} color={C.blue} style={{width:"100%",padding:12}}>GUARDAR</Btn>}</div></div>);}

function UnifiedLogin({onLoginAgent,onLoginStaff}){
  const [name,setName]=useState("");const [pw,setPw]=useState("");const [err,setErr]=useState("");const [loading,setLoading]=useState(false);const [wide,setWide]=useState(typeof window!=="undefined"&&window.innerWidth>=900);
  const [dualChoice,setDualChoice]=useState(null); // {agentMatch, staffMatch} when the same login is valid in both tables
  useEffect(()=>{const h=()=>setWide(window.innerWidth>=900);window.addEventListener("resize",h);return()=>window.removeEventListener("resize",h);},[]);
  // Single login: no more "which arena" tab to pick beforehand — the account
  // itself normally lives in exactly one table (profiles = agente,
  // staff_profiles = staff), so we just check both and route to whichever
  // matches. A person who deliberately holds both an agent-admin AND a
  // staff-admin account (same username/password on purpose) gets a small
  // chooser instead of a hard error — never a silent guess either way.
  const go=async()=>{
    if(!name.trim()||!pw.trim()){setErr("Enter your username and password");return;}
    setLoading(true);setErr("");
    try{
      const [agentResults,staffResults]=await Promise.all([
        db.login(name.trim()).catch(()=>[]),
        staffDb.login(name.trim()).catch(()=>[]),
      ]);
      const agentMatch=(agentResults||[]).find(p=>p.password_hash===pw);
      const staffMatch=(staffResults||[]).find(p=>p.password_hash===pw);
      if(agentMatch&&staffMatch){
        setDualChoice({agentMatch,staffMatch});
        setLoading(false);return;
      }
      if(agentMatch){
        if(!agentMatch.is_active){setErr("Account deactivated.");setLoading(false);return;}
        logAccess("agent",agentMatch);
        onLoginAgent(adaptProfile(agentMatch));
      }else if(staffMatch){
        if(!staffMatch.is_active){setErr("Account deactivated.");setLoading(false);return;}
        logAccess("staff",staffMatch);
        onLoginStaff(adaptStaffProfile(staffMatch));
      }else{
        setErr("Incorrect username or password.");
      }
    }catch(e){setErr("Connection error. Please try again.");}
    setLoading(false);
  };
  const enterAs=(which)=>{
    if(!dualChoice)return;
    if(which==="agent"){logAccess("agent",dualChoice.agentMatch);onLoginAgent(adaptProfile(dualChoice.agentMatch));}
    else{logAccess("staff",dualChoice.staffMatch);onLoginStaff(adaptStaffProfile(dualChoice.staffMatch));}
  };
  const inp={width:"100%",border:`1.5px solid ${C.border}`,borderRadius:9,padding:"12px 14px",fontSize:15,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:C.bg,color:C.text};
  const formCard=dualChoice?(
    <div style={{background:C.card,border:`1.5px solid ${C.border}`,borderRadius:16,padding:"24px 20px"}}>
      <div style={{color:C.text,fontWeight:800,fontSize:15,marginBottom:6,textAlign:"center"}}>You have two accounts</div>
      <div style={{color:C.muted,fontSize:13,marginBottom:18,textAlign:"center"}}>This login exists as both agent and staff. Which one do you want to enter?</div>
      <button onClick={()=>enterAs("agent")} style={{width:"100%",padding:14,fontSize:14,background:C.blue,color:"#fff",border:"none",borderRadius:10,fontWeight:800,cursor:"pointer",fontFamily:"inherit",marginBottom:10}}>🏆 Enter as Agent ({dualChoice.agentMatch.full_name||name})</button>
      <button onClick={()=>enterAs("staff")} style={{width:"100%",padding:14,fontSize:14,background:S.accent,color:"#fff",border:"none",borderRadius:10,fontWeight:800,cursor:"pointer",fontFamily:"inherit",marginBottom:10}}>⚡ Enter as Staff ({dualChoice.staffMatch.full_name||name})</button>
      <button onClick={()=>setDualChoice(null)} style={{width:"100%",padding:10,fontSize:13,background:"transparent",color:C.muted,border:"none",cursor:"pointer",fontFamily:"inherit"}}>Cancel</button>
    </div>
  ):(
    <div style={{background:C.card,border:`1.5px solid ${C.border}`,borderRadius:16,padding:"24px 20px"}}>
      <div style={{marginBottom:16}}><div style={{color:C.muted,fontSize:11,letterSpacing:1,marginBottom:6}}>USERNAME</div><input value={name} onChange={e=>setName(e.target.value)} onKeyDown={e=>e.key==="Enter"&&go()} placeholder="Your username" style={inp}/></div>
      <div style={{marginBottom:20}}><div style={{color:C.muted,fontSize:11,letterSpacing:1,marginBottom:6}}>PASSWORD</div><input type="password" value={pw} onChange={e=>setPw(e.target.value)} onKeyDown={e=>e.key==="Enter"&&go()} placeholder="Your password" style={inp}/></div>
      {err&&<div style={{color:C.red,fontSize:13,marginBottom:14,textAlign:"center",fontWeight:600,padding:"8px 12px",background:C.red2,borderRadius:8}}>{err}</div>}
      <button onClick={go} disabled={loading} style={{width:"100%",padding:14,fontSize:15,background:loading?"#c5cae9":C.blue,color:"#fff",border:"none",borderRadius:10,fontWeight:800,cursor:loading?"not-allowed":"pointer",fontFamily:"inherit",letterSpacing:1}}>{loading?"...":"LET'S GO"}</button>
    </div>
  );
  const lgStyle=<style>{`
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:"Segoe UI",system-ui,sans-serif;background:#fff}
    @keyframes lgFadeUp{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:translateY(0)}}
    @keyframes lgFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
    @keyframes lgSlideIn{from{opacity:0;transform:translateX(-16px)}to{opacity:1;transform:translateX(0)}}
    @keyframes lgPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
    .lg-hero-item{animation:lgFadeUp 0.55s ease both}
    .lg-row{animation:lgSlideIn 0.4s ease both}
    .lg-float{animation:lgFloat 3.5s ease-in-out infinite}
    .lg-pulse{animation:lgPulse 2s ease-in-out infinite}
  `}</style>;
  return(
    <>{lgStyle}
    <div style={{minHeight:"100vh",background:"#fff"}}>

      {/* ── HERO ── */}
      <div style={{background:"linear-gradient(135deg,#0a0a40 0%,#1a1aff 55%,#e8282a 100%)",padding:"0 20px 96px",position:"relative",overflow:"hidden"}}>
        <div style={{position:"absolute",top:-80,right:-80,width:300,height:300,borderRadius:"50%",background:"rgba(255,255,255,0.04)",pointerEvents:"none"}} className="lg-float"/>
        <div style={{position:"absolute",bottom:-100,left:-100,width:360,height:360,borderRadius:"50%",background:"rgba(255,255,255,0.03)",pointerEvents:"none",animationDelay:"1.5s"}} className="lg-float"/>
        <div style={{position:"absolute",top:"50%",left:"50%",width:500,height:500,borderRadius:"50%",background:"rgba(255,255,255,0.025)",transform:"translate(-50%,-50%)",pointerEvents:"none"}}/>

        {[["🏆",4,30,64,0],["🎁",88,22,58,0.8],["🧠",13,66,46,1.4],["🎉",80,64,54,0.4],["🪙",24,14,38,1.1],["⭐",93,50,42,1.8],["🚀",6,80,50,0.6],["🎮",70,12,44,1.3],["💎",30,78,40,0.9]].map(([e,l,t,sz,d],i)=>(
          <div key={i} className="lg-float" style={{position:"absolute",left:`${l}%`,top:`${t}%`,width:sz,height:sz,borderRadius:"50%",background:"rgba(255,255,255,0.12)",border:"1.5px solid rgba(255,255,255,0.25)",backdropFilter:"blur(4px)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:sz*0.5,animationDelay:`${d}s`,pointerEvents:"none",zIndex:1}}>{e}</div>
        ))}
        {/* top nav */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"16px 0 32px",position:"relative",zIndex:2}}>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <Logo sz={40}/>
            <div>
              <div style={{fontFamily:"Georgia,serif",fontSize:17,fontWeight:900,color:"#fff",letterSpacing:2,lineHeight:1.1}}>PERFORMANCE</div>
              <div style={{fontFamily:"Georgia,serif",fontSize:17,fontWeight:900,color:"#ffd700",letterSpacing:2,lineHeight:1.1}}>ARENA</div>
            </div>
          </div>
        </div>

        {/* hero content */}
        <div style={{textAlign:"center",position:"relative",zIndex:2}}>
          <div style={{fontSize:58,lineHeight:1.2,marginBottom:22}} className="lg-float">⚡</div>
          <div className="lg-hero-item" style={{fontFamily:"Georgia,serif",fontSize:wide?64:38,fontWeight:900,color:"#fff",letterSpacing:3,marginBottom:14,animationDelay:"0.1s"}}>PLAY. SCORE. WIN.</div>
          <div className="lg-hero-item" style={{color:"rgba(255,255,255,0.75)",fontSize:16,marginBottom:0,animationDelay:"0.2s"}}>The arena is open. Jump in and see what's waiting for you 🎉</div>
        </div>
      </div>

      {/* ── CONTENT ── */}
      <div style={{maxWidth:960,margin:"0 auto",padding:wide?"40px 32px 60px":"0 0 60px"}}>
        <div style={{display:"flex",justifyContent:"center",padding:wide?"0":"20px 16px 0"}}>

          {/* RIGHT: login form */}
          <div style={{flex:"0 1 420px",minWidth:280,animationDelay:"0.3s"}} className="lg-hero-item">
            <div style={{marginBottom:22}}>
              <div style={{color:C.text,fontWeight:900,fontSize:24,marginBottom:4}}>Ready to play? 🎮</div>
              <div style={{color:C.muted,fontSize:14}}>Log in to see what's inside</div>
            </div>
            {formCard}
          </div>

        </div>
      </div>
    </div>
    </>
  );
}

// ─── DASHBOARD (Agent) ────────────────────────────────────────────────────────

function BulletinCard({bulletin}){
  if(!bulletin||!(bulletin.activities||[]).length)return null;
  const acts=bulletin.activities||[];
  return(
    <div style={{background:"linear-gradient(135deg,#1e3a5f,#1e1b4b)",border:"1.5px solid #3b82f6",borderRadius:16,padding:16,marginBottom:12,boxShadow:"0 4px 20px rgba(59,130,246,0.15)"}}>
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12}}>
        <div style={{fontSize:22}}>📋</div>
        <div>
          <div style={{color:"#fff",fontWeight:800,fontSize:15}}>Actividades de la Semana</div>
          {bulletin.week&&<div style={{color:"#93c5fd",fontSize:11,marginTop:1}}>{bulletin.week}</div>}
        </div>
      </div>
      <div style={{display:"flex",flexDirection:"column",gap:8}}>
        {acts.map((act,i)=>(
          <div key={i} style={{display:"flex",gap:10,alignItems:"flex-start",background:"rgba(255,255,255,0.07)",borderRadius:10,padding:"8px 12px"}}>
            <div style={{width:22,height:22,borderRadius:"50%",background:"#3b82f6",display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:800,color:"#fff",flexShrink:0,marginTop:1}}>{i+1}</div>
            <div style={{color:"#e2e8f0",fontSize:13,lineHeight:1.5}}>{act}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Dashboard({user, allUsers, notifs, weeklyMetrics, riddleAnswers, taskSubmissions, riddleCount, taskCount, isSA, availableWeeks, selectedWeek, lastEvaluatedWeek, onWeekChange, bulletin, onOpenActivities, coinSettings={}, wallet}){
  const [showWeekDetail, setShowWeekDetail] = useState(false);

  return(
    <div style={{paddingBottom:100}}>
      {/* Coins card — tap to see WHY this week went the way it did */}
      <CoinsProgressCard wallet={wallet} expanded={showWeekDetail} onClick={()=>setShowWeekDetail(v=>!v)}/>
      {showWeekDetail&&<WeekDetailCard week={(weeklyMetrics||[])[(weeklyMetrics||[]).length-1]}/>}

      {isSA&&availableWeeks.length>0&&(<Card style={{marginBottom:12,padding:"12px 14px"}}><div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8}}><div><div style={{color:C.muted,fontSize:11,letterSpacing:1,marginBottom:2}}>SEMANA VISUALIZADA</div><div style={{color:C.blue,fontWeight:700,fontSize:13}}>Última evaluada: {availableWeeks[0]}</div></div><select value={selectedWeek} onChange={e=>onWeekChange(e.target.value)} style={{border:`1.5px solid ${C.border}`,borderRadius:8,padding:"7px 11px",fontSize:13,outline:"none",fontFamily:"inherit",background:C.bg,color:C.text,cursor:"pointer"}}>{availableWeeks.map(w=><option key={w} value={w}>{w}</option>)}</select></div></Card>)}
      {!isSA&&lastEvaluatedWeek&&(<Card style={{marginBottom:12,padding:"10px 14px",background:`${C.blue}06`,border:`1.5px solid ${C.blue}20`}}><div style={{display:"flex",alignItems:"center",gap:8}}><span style={{fontSize:16}}>📅</span><div style={{color:C.muted,fontSize:12}}>Última semana evaluada: <strong style={{color:C.blue}}>{lastEvaluatedWeek}</strong></div></div></Card>)}
      {onOpenActivities&&<ActivityBubbles gameId={user.game_id||user.username||""} onOpen={onOpenActivities}/>}
      {onOpenActivities&&<ActivityDashboardCard gameId={user.game_id||user.username||""} onOpen={onOpenActivities}/>}
      <BulletinCard bulletin={bulletin}/>
      {/* Avatar + identity card */}
      <Card style={{marginBottom:12,display:"flex",alignItems:"center",gap:14}}>
        <Av av={user.avatar} sz={64}/>
        <div style={{flex:1}}>
          <div style={{color:C.text,fontWeight:900,fontSize:17}}>{user.name}</div>
          {user.project&&<div style={{color:C.muted,fontSize:12,marginTop:4}}>{user.project}</div>}
        </div>
        <div style={{textAlign:"right"}}>
          <div style={{color:C.muted,fontSize:10,letterSpacing:1}}>PREMIOS HASTA</div>
          <div style={{color:C.gold,fontWeight:900,fontSize:20}}>Cat. {unlockedCategory(wallet?.earned||0)}</div>
        </div>
      </Card>

      {/* Mi equipo */}
      <Card style={{marginBottom:12,border:`1.5px solid ${C.blue}22`}}>
        <div style={{color:C.muted,fontSize:11,letterSpacing:2,marginBottom:12}}>MI EQUIPO</div>
        <div style={{display:"flex",flexDirection:"column",gap:10}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 12px",background:C.bg,borderRadius:10}}>
            <div style={{color:C.muted,fontSize:12}}>🎯 Team Coach</div>
            <div style={{color:C.blue,fontWeight:700,fontSize:13}}>{user.coach_id||"—"}</div>
          </div>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 12px",background:C.bg,borderRadius:10}}>
            <div style={{color:C.muted,fontSize:12}}>🔍 QA Coach</div>
            <div style={{color:C.blue,fontWeight:700,fontSize:13}}>{user.qa_coach||"—"}</div>
          </div>
        </div>
      </Card>

      {/* Semanas del mes */}
      <Card style={{marginBottom:12}}>
        <div style={{color:C.muted,fontSize:11,letterSpacing:2,marginBottom:10}}>SEMANAS EVALUADAS</div>
        {(weeklyMetrics||[]).length===0?(
          <div style={{textAlign:"center",color:C.muted,fontSize:13,padding:20}}>No hay datos de semanas aun.</div>
        ):(
          <div style={{display:"grid",gridTemplateColumns:`repeat(${Math.min((weeklyMetrics||[]).length,5)},1fr)`,gap:8}}>
            {(weeklyMetrics||[]).map((w,i)=>{
              const wPts=(w.qa_pts||0)+(w.aht_pts||0)+(w.attendance_pts||0);
              const wMax=KPI_WEEK_MAX;
              const wTone=weekTone(wPts);
              const wColor=wTone==="good"?C.green:wTone==="warn"?C.yellow:C.red;
              return(
                <div key={i} style={{background:`${wColor}15`,border:`1px solid ${wColor}40`,borderRadius:10,padding:"9px 5px",textAlign:"center"}}>
                  <div style={{color:C.muted,fontSize:9,marginBottom:2}}>{w.week||`S${i+1}`}</div>
                  <div style={{color:C.text,fontWeight:900,fontSize:18}}>{wPts}</div>
                  <div style={{color:C.muted,fontSize:9}}>/{wMax}</div>
                  <div style={{marginTop:4}}>
                    <Bar val={wPts} max={wMax} color={wColor} h={4}/>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

    </div>
  );
}

// Small up/down movement indicator vs. last evaluated week. `delta` is in
// RANK positions (positive = moved up, i.e. rank number got smaller).
function RankDelta({delta}){
  if(delta===null||delta===undefined) return <span style={{color:C.muted,fontSize:11,fontWeight:700}}>—</span>;
  if(delta===0) return <span style={{color:C.muted,fontSize:11,fontWeight:700}}>▬ 0</span>;
  const up=delta>0;
  return <span style={{color:up?"#22c55e":"#ef4444",fontSize:11,fontWeight:700}}>{up?"▲":"▼"} {Math.abs(delta)}</span>;
}

function Leaderboard({user,allUsers,shop,coinSettings={},lastEvaluatedWeek}){
  const [lbSearch,setLbSearch]=useState("");
  const [rankings,setRankings]=useState([]);
  const [loading,setLoading]=useState(true);
  const medals=["🥇","🥈","🥉"];

  useEffect(()=>{
    async function loadRankings(){
      try{
        const hdr={apikey:SUPABASE_KEY,Authorization:`Bearer ${SUPABASE_KEY}`};
        const [actData,bonData]=await Promise.all([
          sbAll("activity_registrations?status=eq.approved&select=game_id,points_awarded&order=id.asc").catch(()=>[]),
          sbAll("coin_bonuses?select=game_id,coins&order=id.asc").catch(()=>[]),
        ]);
        const [kpiData,rdlData,tskData]=await Promise.all([
          sbAll("weekly_metrics?select=game_id,week,qa_pts,aht_pts,attendance_pts&order=id.asc").catch(()=>[]),
          sbAll("agent_riddle_answers?approved=eq.true&select=game_id&order=id.asc").catch(()=>[]),
          sbAll("agent_task_submissions?approved=eq.true&select=game_id&order=id.asc").catch(()=>[]),
        ]);
        const rc=coinSettings?.riddle_coins??2;
        const tc=coinSettings?.task_coins??2;

        // Ranking por COINS GANADOS del trimestre (performance + riddles/tasks + actividades
        // + bonos + kudos + referidos). Una vez con todas las semanas y otra sin la última
        // semana subida, para mostrar si cada agente subió o bajó de puesto.
        const kpiMapAll={},kpiMapPrev={};
        (kpiData||[]).forEach((r)=>{
          const pts=(r.qa_pts||0)+(r.aht_pts||0)+(r.attendance_pts||0);
          kpiMapAll[r.game_id]=(kpiMapAll[r.game_id]||0)+pts;
          if(!lastEvaluatedWeek||r.week!==lastEvaluatedWeek) kpiMapPrev[r.game_id]=(kpiMapPrev[r.game_id]||0)+pts;
        });
        const rdlMap={};(rdlData||[]).forEach((r)=>{rdlMap[r.game_id]=(rdlMap[r.game_id]||0)+1;});
        const tskMap={};(tskData||[]).forEach((t)=>{tskMap[t.game_id]=(tskMap[t.game_id]||0)+1;});
        const extraMap={};
        (actData||[]).forEach((a)=>{extraMap[a.game_id]=(extraMap[a.game_id]||0)+(a.points_awarded||0);});
        (bonData||[]).forEach((b)=>{extraMap[b.game_id]=(extraMap[b.game_id]||0)+(b.coins||0);});

        const buildTotals=(kpiMap)=>{
          const totals={};
          const ids=new Set([...Object.keys(kpiMap),...Object.keys(rdlMap),...Object.keys(tskMap),...Object.keys(extraMap)]);
          ids.forEach(gid=>{totals[gid]=(kpiMap[gid]||0)+(rdlMap[gid]||0)*rc+(tskMap[gid]||0)*tc+(extraMap[gid]||0);});
          return totals;
        };
        const totals=buildTotals(kpiMapAll);
        const totalsPrev=buildTotals(kpiMapPrev);
        const socialCoins=(u)=>(u.kudos||0)+(u.gold_kudos||0)*5+((u.referrals||[]).reduce((s,r)=>s+(r.approved?5:1),0));

        const activeUsers=allUsers.filter(u=>u.active);
        const findIn=(map,u)=>{
          const byId=map[u.game_id];
          if(byId!==undefined)return byId;
          const key=Object.keys(map).find(k=>
            k.toLowerCase()===(u.game_id||"").toLowerCase()||
            k.toLowerCase()===(u.username||"").toLowerCase()
          );
          return key?map[key]:0;
        };
        const coveredIds=new Set(activeUsers.flatMap(u=>[
          (u.game_id||"").toLowerCase(),(u.username||"").toLowerCase()
        ].filter(Boolean)));
        const orphans=Object.entries(totals)
          .filter(([gid])=>!coveredIds.has(gid.toLowerCase()))
          .map(([game_id,pts])=>({game_id,pts,ptsPrev:totalsPrev[game_id]||0,profile:null}));
        const ranked=[
          ...activeUsers.map(u=>({game_id:u.game_id||u.username,pts:findIn(totals,u)+socialCoins(u),ptsPrev:findIn(totalsPrev,u)+socialCoins(u),profile:u})),
          ...orphans,
        ].sort((a,b)=>b.pts-a.pts);

        // Rank as of last week, from the SAME set sorted by ptsPrev, to compute
        // the delta in rank positions (not just points).
        const rankedPrev=[...ranked].sort((a,b)=>b.ptsPrev-a.ptsPrev);
        const prevRankByGameId={};
        rankedPrev.forEach((r,i)=>{prevRankByGameId[r.game_id]=i+1;});
        const withDelta=ranked.map((r,i)=>({
          ...r,
          delta:lastEvaluatedWeek?(prevRankByGameId[r.game_id]-(i+1)):null,
        }));
        setRankings(withDelta);
      }catch(e){console.error(e);}
      setLoading(false);
    }
    loadRankings();
  },[allUsers,lastEvaluatedWeek]);

  const filtered=rankings.filter(r=>(!lbSearch||(r.game_id.toLowerCase().includes(lbSearch.toLowerCase())||(r.profile?.username||"").toLowerCase().includes(lbSearch.toLowerCase()))));
  const podium=!lbSearch?filtered.slice(0,3):[];
  const rest=!lbSearch?filtered.slice(3):filtered;
  const myEntry=rankings.find(r=>r.profile?.game_id===user.game_id);
  const myRank=myEntry?rankings.indexOf(myEntry)+1:null;
  const nextUp=myRank&&myRank>1?rankings[myRank-2]:null;

  const podiumOrder=podium.length===3?[podium[1],podium[0],podium[2]]:podium; // 2nd, 1st, 3rd for the classic podium layout
  const podiumHeights=podium.length===3?[172,212,152]:[];
  const podiumBorder=["#cbd5e1","#fde68a","#f0997b"];
  const podiumTextBg=["#cbd5e1","#fde68a","#f0997b"];

  return(
    <div style={{paddingBottom:100}}>
      <Card style={{marginBottom:14,background:`linear-gradient(135deg,${C.blue},${C.red})`,border:"none"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:podium.length===3?18:0}}>
          <div>
            <div style={{color:"#fff",fontWeight:900,fontSize:20,letterSpacing:1}}>🏆 RANKING</div>
            <div style={{color:"rgba(255,255,255,0.6)",fontSize:11,marginTop:2}}>Coins ganados este trimestre</div>
          </div>
        </div>
        {podium.length===3&&(
          <div style={{display:"flex",alignItems:"flex-end",justifyContent:"center",gap:8}}>
            {podiumOrder.map((r,idx)=>{
              const rank=idx===1?1:idx===0?2:3; // 2nd,1st,3rd order → real rank
              const u=r.profile;
              const isMe=u?.game_id===user.game_id;
              const isFirst=rank===1;
              return(
                <div key={r.game_id} style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"flex-end",height:podiumHeights[idx],width:isFirst?114:106}}>
                  {isFirst&&<div style={{fontSize:22,marginBottom:6,color:"#fde68a"}}>★</div>}
                  <div style={{position:"relative",marginBottom:8}}>
                    <Av av={u?.avatar} sz={isFirst?76:56} shop={shop}/>
                    <div style={{position:"absolute",top:-6,left:-6,width:isFirst?24:22,height:isFirst?24:22,borderRadius:"50%",background:podiumTextBg[rank-1],color:rank===2?"#0a0a40":rank===1?"#78350f":"#4a1b0c",fontWeight:900,fontSize:11,display:"flex",alignItems:"center",justifyContent:"center",border:"2px solid rgba(255,255,255,0.5)"}}>{rank}</div>
                  </div>
                  <div style={{color:"#fff",fontWeight:isFirst?800:700,fontSize:isFirst?15:13,textAlign:"center",maxWidth:106,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{u?.name||r.game_id}{isMe&&" (TÚ)"}</div>
                  <div style={{color:"#fde68a",fontWeight:900,fontSize:isFirst?19:16,marginTop:2}}>{r.pts}</div>
                  <div style={{marginTop:2}}><RankDelta delta={r.delta}/></div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {myRank&&(
        <Card style={{marginBottom:14,border:`1.5px solid ${C.blue}`,background:`${C.blue}08`}}>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <Av av={myEntry?.profile?.avatar} sz={40} shop={shop}/>
            <div style={{flex:1,minWidth:0}}>
              <div style={{color:C.muted,fontSize:11,fontWeight:700}}>Tu posición</div>
              <div style={{color:C.text,fontWeight:800,fontSize:15}}>#{myRank} · {myEntry.pts} 🪙</div>
            </div>
            <div style={{textAlign:"right"}}>
              {nextUp?(
                <>
                  <div style={{color:C.blue,fontWeight:800,fontSize:12}}>{Math.max(0,(nextUp.pts-myEntry.pts)+1)} 🪙</div>
                  <div style={{color:C.muted,fontSize:10}}>para subir 1 puesto</div>
                </>
              ):(
                <div style={{color:C.gold,fontWeight:800,fontSize:12}}>🥇 ¡Vas primero!</div>
              )}
            </div>
          </div>
        </Card>
      )}

      <div style={{marginBottom:8}}>
        <input value={lbSearch} onChange={e=>setLbSearch(e.target.value)} placeholder="🔍 Buscar agente..." style={{width:"100%",border:`1.5px solid ${C.border}`,borderRadius:10,padding:"9px 14px",fontSize:13,outline:"none",fontFamily:"inherit",background:C.bg,color:C.text,boxSizing:"border-box"}}/>
      </div>
      {loading&&<div style={{textAlign:"center",padding:40,color:C.muted}}>Cargando ranking...</div>}
      {!loading&&rest.map((r)=>{
        const u=r.profile;
        const isMe=u?.game_id===user.game_id;
        const i=rankings.indexOf(r);
        return(
          <div key={r.game_id} style={{display:"flex",alignItems:"center",gap:12,padding:"11px 14px",marginBottom:8,borderRadius:14,background:isMe?`${C.blue}10`:C.card,border:`1.5px solid ${isMe?C.blue:C.border}`,boxShadow:isMe?`0 0 14px ${C.blue}2a`:"none"}}>
            <div style={{width:26,textAlign:"center",fontWeight:900,color:C.muted,fontSize:13}}>#{i+1}</div>
            <Av av={u?.avatar} sz={42} shop={shop}/>
            <div style={{flex:1,minWidth:0}}>
              <div style={{color:C.text,fontWeight:700,fontSize:14}}>{u?.name||r.game_id}{isMe&&<span style={{color:C.blue,fontSize:11}}> - TU</span>}</div>
              <div style={{color:C.muted,fontSize:11,marginTop:2}}>{u?.project||"—"}</div>
            </div>
            <div style={{textAlign:"right"}}>
              <div style={{color:C.blue,fontWeight:900,fontSize:17}}>{r.pts} 🪙</div>
              <RankDelta delta={r.delta}/>
            </div>
          </div>
        );
      })}
      {!loading&&rankings.length===0&&<Card style={{textAlign:"center",padding:40}}><div style={{fontSize:48,marginBottom:8}}>📭</div><div style={{color:C.muted}}>No hay datos de métricas aún.</div></Card>}
    </div>
  );
}

function PrizeCard({p,coins,onRedeem,locked=false,lockMsg="",limitReached=false,busy=false,reserved=0}){
  const cost=p.pts||p.points_cost||0;
  const stock=p.stock!==undefined?p.stock:(p.stock_remaining??0);
  const noStock=stock!==-1&&stock<=0; // -1 means unlimited
  const canBuy=!locked&&!limitReached&&!noStock&&coins>=cost;
  const lastOne=stock===1;
  // Sin piezas libres pero con canjes pendientes/aprobados: aún puede liberarse una si se cancela
  const inReview=noStock&&reserved>0;
  return(
    <div style={{display:"flex",alignItems:"center",gap:12,padding:"12px 13px",borderRadius:14,border:`1.5px solid ${locked?"#e8eaf6":canBuy?C.green:C.border}`,background:locked?"#f9fafb":canBuy?`${C.green}06`:C.bg,marginBottom:10,opacity:locked||noStock?0.65:1,transition:"all 0.2s"}}>
      <div style={{width:50,height:50,borderRadius:12,background:locked?"#e8eaf6":`linear-gradient(135deg,${C.blue}18,${C.red}10)`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:28,flexShrink:0,border:`1.5px solid ${locked?C.border:C.blue}20`}}>
        {locked?"🔒":p.emoji||"🎁"}
      </div>
      <div style={{flex:1,minWidth:0}}>
        <div style={{color:locked?C.muted:C.text,fontWeight:700,fontSize:14,marginBottom:3}}>{p.name}</div>
        {p.description&&<div style={{color:C.muted,fontSize:11,marginBottom:4,lineHeight:1.4}}>{p.description}</div>}
        <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}>
          {inReview?<span style={{color:C.yellow,fontSize:11,fontWeight:700}}>⏳ En revisión</span>
            :noStock?<span style={{color:C.red,fontSize:11,fontWeight:700}}>Agotado</span>
            :stock===-1?<span style={{color:C.muted,fontSize:11}}>Disponible</span>
            :lastOne?<span style={{color:C.red,fontSize:11,fontWeight:800}}>🔥 ¡Último disponible!</span>
            :<span style={{color:C.muted,fontSize:11}}>Quedan {stock}</span>}
        </div>
      </div>
      <div style={{textAlign:"right",flexShrink:0,maxWidth:150}}>
        <div style={{display:"flex",alignItems:"center",gap:3,justifyContent:"flex-end",marginBottom:5}}>
          <span style={{fontSize:15}}>🪙</span>
          <span style={{color:locked?C.muted:canBuy?C.gold:C.muted,fontWeight:900,fontSize:17}}>{cost}</span>
        </div>
        {locked
          ?<span style={{color:C.muted,fontSize:11,fontWeight:600}}>{lockMsg}</span>
          :<Btn onClick={()=>onRedeem(p)} disabled={!canBuy||busy} color={canBuy?C.red:"#9ca3af"} sm>{inReview?"En revisión":noStock?"Agotado":limitReached?"Sin canjes":canBuy?"Canjear":"Sin coins"}</Btn>
        }
      </div>
    </div>
  );
}

function Rewards({user,prizes,onRedeem,weeklyMetrics,riddleAnswers,taskSubmissions,riddleCount,taskCount,coinSettings={},activityRegistrations=[]}){
  const [tab,setTab]=useState("store");
  const [myRedemptions,setMyRedemptions]=useState([]);
  const [seasonStart,setSeasonStart]=useState(null);
  const [extra,setExtra]=useState(0);
  const [reserved,setReserved]=useState({}); // reward_id -> canjes pendientes/aprobados (piezas apartadas)
  const [liveStock,setLiveStock]=useState({}); // stock fresco de la base (la lista de premios puede estar vieja)
  const [busy,setBusy]=useState(false);
  const reload=async()=>{
    const [reds,ss,un,resv,fresh]=await Promise.all([db.getMyRedemptions(user.id).catch(()=>[]),db.getSeasonStart(),db.getMyUnlocks(user.game_id||user.username||""),db.getReservations().catch(()=>[]),db.getPrizes().catch(()=>null)]);
    setMyRedemptions(reds||[]);setSeasonStart(ss);setExtra(extraRedemptions(un||[],ss));
    const rv={};(resv||[]).forEach(x=>{rv[x.reward_id]=(rv[x.reward_id]||0)+1;});setReserved(rv);
    if(Array.isArray(fresh)){const st={};fresh.forEach(x=>{st[x.id]=x.stock;});setLiveStock(st);}
  };
  useEffect(()=>{reload();const t=setInterval(()=>{if(!document.hidden)reload();},30000);return()=>clearInterval(t);},[user.id]);
  const sc=calcScoreCoins(weeklyMetrics,riddleAnswers,taskSubmissions,user.kudos,user.gold_kudos,user.referrals,coinSettings,activityRegistrations);
  const earned=sc.coins;
  const seasonReds=inSeason(myRedemptions,seasonStart);
  const coins=Math.max(0,earned-spentCoins(seasonReds));
  const cat=unlockedCategory(earned);
  const used=usedRedemptions(seasonReds);
  const limit=MAX_REDEMPTIONS+extra;
  const limitReached=used>=limit;
  const handleRedeem=async p=>{if(busy)return;setBusy(true);try{await onRedeem(p);}finally{await reload();setBusy(false);}};
  const activePrizes=(prizes||[]).filter(p=>p.active!==false);
  const catOf=p=>Math.min(3,Math.max(1,p.minLevel||p.min_level||1));
  const sections=[1,2,3].map(n=>({n,items:activePrizes.filter(p=>catOf(p)===n)})).filter(x=>x.items.length>0);
  const range=items=>{const c=items.map(p=>p.points_cost||p.pts||0);return `${Math.min(...c)}–${Math.max(...c)} 🪙`;};
  return(
    <div style={{paddingBottom:100}}>
      {/* Tabs */}
      <div style={{display:"flex",gap:6,marginBottom:14}}>
        {[{id:"store",label:"🏪 Tienda"},{id:"history",label:`📦 Mis Canjes (${myRedemptions.length})`}].map(t=>(
          <button key={t.id} onClick={()=>setTab(t.id)} style={{padding:"8px 16px",borderRadius:9,border:`1.5px solid ${tab===t.id?C.blue:C.border}`,background:tab===t.id?`${C.blue}12`:"#fff",color:tab===t.id?C.blue:C.muted,fontWeight:700,fontSize:12,cursor:"pointer",fontFamily:"inherit"}}>{t.label}</button>
        ))}
      </div>

      {/* History tab */}
      {tab==="history"&&(
        <div>
          {myRedemptions.length===0?(
            <Card style={{textAlign:"center",padding:40}}>
              <div style={{fontSize:48,marginBottom:8}}>📦</div>
              <div style={{color:C.muted}}>No has canjeado nada aún.</div>
            </Card>
          ):myRedemptions.map((r,i)=>{
            const statusColor={pending:C.yellow,approved:C.green,delivered:C.blue,cancelled:C.red};
            const statusLabel={pending:"⏳ Pendiente",approved:"✅ Aprobado",delivered:"📦 Entregado",cancelled:"❌ Cancelado"};
            const prizeLookup=prizes?.find(px=>px.id===r.reward_id);
            const rName=prizeLookup?.name||r.reward_name||"Premio";
            const rEmoji=prizeLookup?.emoji||"🎁";
            const rDate=r.redeemed_at;
            const isApproved=r.status==="approved";
            return(
              <Card key={r.id||i} style={{marginBottom:10,border:isApproved?`2px solid ${C.green}`:undefined}}>
                {isApproved&&(
                  <div style={{background:`${C.green}12`,border:`1px solid ${C.green}30`,borderRadius:8,padding:"8px 12px",marginBottom:10,display:"flex",alignItems:"center",gap:8}}>
                    <span style={{fontSize:20}}>🚚</span>
                    <div>
                      <div style={{color:C.green,fontWeight:800,fontSize:12}}>¡En camino!</div>
                      <div style={{color:C.muted,fontSize:11}}>Tu premio fue aprobado y está siendo preparado para entrega.</div>
                    </div>
                  </div>
                )}
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
                  <div style={{flex:1}}>
                    <div style={{color:C.text,fontWeight:700,fontSize:14,marginBottom:4}}>{rEmoji} {rName}</div>
                    <div style={{color:C.muted,fontSize:12}}>{rDate?new Date(rDate).toLocaleString("es-MX",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}):"—"}</div>
                  </div>
                  <div style={{textAlign:"right"}}>
                    <div style={{display:"flex",alignItems:"center",gap:4,justifyContent:"flex-end",marginBottom:4}}>
                      <span>🪙</span>
                      <span style={{color:C.red,fontWeight:700}}>-{r.points_spent||r.coins_spent||0}</span>
                    </div>
                    <span style={{padding:"2px 8px",borderRadius:6,background:`${statusColor[r.status]||C.muted}18`,color:statusColor[r.status]||C.muted,fontSize:11,fontWeight:700}}>{statusLabel[r.status]||r.status}</span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {tab==="store"&&<div>
      {/* Header */}
      <div style={{background:`linear-gradient(135deg,${C.blue} 0%,#3b0764 50%,${C.red} 100%)`,borderRadius:20,padding:"18px 16px",marginBottom:14}}>
        <div style={{color:"#fff",fontWeight:900,fontSize:22,letterSpacing:1,marginBottom:14}}>🏪 TIENDA</div>
        <div style={{background:"rgba(255,255,255,0.12)",borderRadius:14,padding:"12px 16px",display:"flex",alignItems:"center",justifyContent:"space-between",gap:10}}>
          <div>
            <div style={{color:"rgba(255,255,255,0.6)",fontSize:10,letterSpacing:1,marginBottom:2}}>TU SALDO</div>
            <div style={{display:"flex",alignItems:"center",gap:6}}>
              <span style={{fontSize:24}}>🪙</span>
              <span style={{color:C.gold,fontWeight:900,fontSize:30,lineHeight:1}}>{coins}</span>
            </div>
          </div>
          <div style={{textAlign:"right"}}>
            <div style={{color:"rgba(255,255,255,0.5)",fontSize:10,marginBottom:2}}>GANADOS ESTE TRIMESTRE</div>
            <div style={{color:"#fff",fontWeight:800,fontSize:16}}>{earned}</div>
            <div style={{color:"rgba(255,255,255,0.6)",fontSize:11}}>Premios hasta Categoría {cat}</div>
          </div>
        </div>
        <div style={{color:limitReached?"#fecaca":"rgba(255,255,255,0.75)",fontSize:12,fontWeight:700,marginTop:10}}>
          🛍️ Canjes del trimestre: {used}/{limit}{limitReached?" — pide a un admin que te desbloquee más":""}
        </div>
      </div>

      {sections.map(({n,items})=>{
        const locked=cat<n;
        return(
          <div key={n} style={{marginBottom:18}}>
            <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
              <div style={{width:4,height:20,borderRadius:2,background:n===1?C.gold:n===2?C.blue:C.purple}}/>
              <div style={{color:C.text,fontWeight:800,fontSize:14}}>Categoría {n}{n===1?" · para todos":""}</div>
              <div style={{flex:1,height:1,background:C.border}}/>
              <span style={{color:C.muted,fontSize:11}}>{items.length} premios · {range(items)}</span>
            </div>
            {locked&&<div style={{color:C.muted,fontSize:11,fontWeight:700,marginBottom:8}}>🔒 Se abre con {CATEGORY_GATES[n]} coins ganados en el trimestre — llevas {earned}.</div>}
            {items.map(p=><PrizeCard key={p.id} p={liveStock[p.id]!==undefined?{...p,stock:liveStock[p.id]}:p} reserved={reserved[p.id]||0} coins={coins} onRedeem={handleRedeem} locked={locked} lockMsg={`Faltan ${Math.max(0,CATEGORY_GATES[n]-earned)} ganados`} limitReached={limitReached} busy={busy}/>)}
          </div>
        );
      })}

      {activePrizes.length===0&&(
        <Card style={{textAlign:"center",padding:40}}>
          <div style={{fontSize:48,marginBottom:8}}>🏪</div>
          <div style={{color:C.muted,fontSize:14}}>La tienda está vacía por ahora.</div>
          <div style={{color:C.muted,fontSize:12,marginTop:4}}>El admin agregará premios pronto.</div>
        </Card>
      )}
    </div>}
    </div>
  );
}

// ─── ADMIN: canjes extra por agente ───────────────────────────────────────────
// Cada agente tiene MAX_REDEMPTIONS canjes por trimestre; un admin puede darle más con motivo.
function UnlocksTab({allUsers,cu,toast}){
  const [who,setWho]=useState("");const [extra,setExtra]=useState("1");const [reason,setReason]=useState("");
  const [rows,setRows]=useState([]);const [seasonStart,setSeasonStart]=useState(null);const [info,setInfo]=useState(null);const [busy,setBusy]=useState(false);
  const agents=(allUsers||[]).filter(u=>u.active&&u.role==="user");
  const label=u=>`${u.name} · ${u.game_id||u.username}`;
  const inp={width:"100%",border:`1.5px solid ${C.border}`,borderRadius:9,padding:"10px 13px",fontSize:14,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:C.bg,color:C.text};
  const load=async()=>{
    const ss=await db.getSeasonStart();setSeasonStart(ss);
    setRows(await sbAll("redemption_unlocks?select=*&order=created_at.desc,id.asc").catch(()=>[]));
  };
  useEffect(()=>{load();},[]);
  const target=agents.find(u=>label(u)===who);
  useEffect(()=>{
    (async()=>{
      if(!target){setInfo(null);return;}
      const [reds,un]=await Promise.all([db.getMyRedemptions(target.id).catch(()=>[]),db.getMyUnlocks(target.game_id||target.username||"")]);
      setInfo({used:usedRedemptions(inSeason(reds||[],seasonStart)),limit:MAX_REDEMPTIONS+extraRedemptions(un||[],seasonStart)});
    })();
  },[who,seasonStart,rows.length]);
  const give=async()=>{
    const n=Number(extra);
    if(!target){toast("Elige a un agente de la lista");return;}
    if(!Number.isInteger(n)||n<=0||n>10){toast("Los canjes extra deben ser de 1 a 10");return;}
    if(!reason.trim()){toast("Escribe el motivo");return;}
    setBusy(true);
    try{
      await sbFetch("redemption_unlocks",{method:"POST",prefer:"return=minimal",body:JSON.stringify({game_id:target.game_id||target.username,extra:n,reason:reason.trim(),granted_by:cu.game_id||cu.username||cu.name||"admin"})});
      db.createNotif({recipient_id:target.id,title:"🔓 Canjes extra desbloqueados",message:`Un admin te desbloqueó ${n} canje${n===1?"":"s"} extra en la tienda.`,type:"info",is_read:false}).catch(()=>{});
      setWho("");setReason("");setExtra("1");toast(`🔓 +${n} canje${n===1?"":"s"} para ${target.name}`);load();
    }catch(e){toast("Error: corre primero el SQL de canjes extra");}
    setBusy(false);
  };
  const seasonRows=inSeason(rows,seasonStart,"created_at");
  return(
    <div>
      <Card style={{marginBottom:14,border:`1.5px solid ${C.purple}33`}}>
        <div style={{color:C.purple,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:6}}>DESBLOQUEAR CANJES EXTRA</div>
        <div style={{color:C.muted,fontSize:12,marginBottom:12}}>Cada agente puede hacer {MAX_REDEMPTIONS} canjes por trimestre. Aquí le das más a una persona concreta.</div>
        <div style={{marginBottom:10}}>
          <div style={{color:C.muted,fontSize:11,marginBottom:4}}>AGENTE</div>
          <input list="unlock-agents" value={who} onChange={e=>setWho(e.target.value)} style={inp} placeholder="Escribe para buscar..."/>
          <datalist id="unlock-agents">{agents.map(u=><option key={u.id} value={label(u)}/>)}</datalist>
          {info&&<div style={{color:C.muted,fontSize:11,marginTop:4}}>Canjes este trimestre: {info.used} de {info.limit}</div>}
        </div>
        <div style={{display:"flex",gap:10,marginBottom:10}}>
          <div style={{width:110}}><div style={{color:C.muted,fontSize:11,marginBottom:4}}>EXTRA</div><input type="number" min={1} max={10} value={extra} onChange={e=>setExtra(e.target.value)} style={inp}/></div>
          <div style={{flex:1}}><div style={{color:C.muted,fontSize:11,marginBottom:4}}>MOTIVO</div><input value={reason} onChange={e=>setReason(e.target.value)} style={inp} placeholder="Por qué se le desbloquea"/></div>
        </div>
        <Btn onClick={give} disabled={busy} color={C.purple} style={{width:"100%",padding:11}}>{busy?"Guardando...":"🔓 Desbloquear"}</Btn>
      </Card>
      {seasonRows.length>0&&(
        <div>
          <div style={{color:C.muted,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:8}}>DESBLOQUEOS DE ESTE TRIMESTRE</div>
          {seasonRows.map(r=>(
            <div key={r.id} style={{display:"flex",justifyContent:"space-between",gap:10,padding:"9px 0",borderBottom:`1px solid ${C.border}`}}>
              <div style={{minWidth:0}}>
                <div style={{color:C.text,fontWeight:700,fontSize:13}}>{r.game_id}</div>
                <div style={{color:C.muted,fontSize:11}}>{r.reason} — por {r.granted_by} · {new Date(r.created_at).toLocaleString("es-MX",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"})}</div>
              </div>
              <div style={{color:C.purple,fontWeight:900,fontSize:14,flexShrink:0}}>+{r.extra}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── ADMIN: quién entra a la app ───────────────────────────────────────────────
function AccessTab({allUsers}){
  const [rows,setRows]=useState([]);const [loading,setLoading]=useState(true);const [err,setErr]=useState(false);
  const [days,setDays]=useState(7);const [q,setQ]=useState("");
  const [view,setView]=useState("log");
  const since=new Date(Date.now()-days*86400000).toISOString();
  useEffect(()=>{
    (async()=>{
      setLoading(true);setErr(false);
      try{setRows(await sbAll(`app_logins?select=*&logged_in_at=gte.${encodeURIComponent(since)}&order=logged_in_at.desc,id.asc`));}
      catch(e){setRows([]);setErr(true);}
      setLoading(false);
    })();
  },[days]);
  const agents=(allUsers||[]).filter(u=>u.active&&u.role==="user");
  const byAgent={};
  rows.filter(r=>r.user_type==="agent").forEach(r=>{const k=String(r.game_id||"").toUpperCase();const a=byAgent[k]||(byAgent[k]={count:0,last:r.logged_in_at,name:r.user_name,gid:r.game_id});a.count++;if(r.logged_in_at>a.last)a.last=r.logged_in_at;});
  const entered=Object.keys(byAgent).length;
  const never=agents.filter(u=>!byAgent[String(u.game_id||u.username||"").toUpperCase()]);
  const dayKey=iso=>new Date(iso).toLocaleDateString("es-MX",{day:"2-digit",month:"short"});
  const perDay={};rows.forEach(r=>{const d=dayKey(r.logged_in_at);const x=perDay[d]||(perDay[d]=new Set());x.add(`${r.user_type}|${String(r.game_id||"").toUpperCase()}`);});
  const shown=rows.filter(r=>!q.trim()||`${r.user_name||""} ${r.game_id||""}`.toLowerCase().includes(q.toLowerCase())).slice(0,100);
  const exportCsv=()=>{
    const qq=v=>`"${String(v??"").replace(/"/g,'""')}"`;
    const lines=[["fecha_hora","tipo","game_id","nombre"].join(",")];
    rows.forEach(r=>lines.push([qq(new Date(r.logged_in_at).toLocaleString("es-MX")),qq(r.user_type),qq(r.game_id),qq(r.user_name)].join(",")));
    const blob=new Blob(["\ufeff"+lines.join("\n")],{type:"text/csv;charset=utf-8"});
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`accesos_${new Date().toISOString().slice(0,10)}.csv`;a.click();URL.revokeObjectURL(a.href);
  };
  const inp={width:"100%",border:`1.5px solid ${C.border}`,borderRadius:9,padding:"9px 13px",fontSize:13,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:C.bg,color:C.text};
  return(
    <div>
      <Card style={{marginBottom:14,background:`${C.blue}08`,border:`1.5px solid ${C.blue}20`}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}>
          <div>
            <div style={{color:C.blue,fontWeight:800,fontSize:14,marginBottom:2}}>👣 Accesos a la app</div>
            <div style={{color:C.muted,fontSize:12}}>Cada inicio de sesión de agentes y staff, con fecha y hora</div>
          </div>
          <div style={{display:"flex",gap:6,alignItems:"center"}}>
            <select value={days} onChange={e=>setDays(+e.target.value)} style={{...inp,width:"auto"}}>{[1,7,30,90].map(d=><option key={d} value={d}>{d===1?"Último día":`Últimos ${d} días`}</option>)}</select>
            <Btn onClick={exportCsv} color={C.green} sm>⬇️ CSV</Btn>
          </div>
        </div>
      </Card>
      <div style={{display:"flex",gap:6,marginBottom:14}}>
        {[["log","📋 Accesos"],["coaches","🏅 Ranking de coaches por uso"]].map(([id,label])=>(
          <button key={id} onClick={()=>setView(id)} style={{flex:1,padding:"9px 6px",borderRadius:9,border:`1.5px solid ${view===id?C.blue:C.border}`,background:view===id?`${C.blue}12`:"#fff",color:view===id?C.blue:C.muted,fontWeight:700,fontSize:12,cursor:"pointer",fontFamily:"inherit"}}>{label}</button>
        ))}
      </div>
      {view==="coaches"&&<CoachUsageBoard allUsers={allUsers} isAdmin/>}
      {view==="log"&&err&&<Card style={{marginBottom:14,color:C.red,fontSize:13}}>No se pudo leer app_logins. Corre primero el SQL de accesos (sql/2026-10-19_categorias_historico.sql).</Card>}
      {view==="log"&&loading&&<div style={{textAlign:"center",padding:30,color:C.muted}}>Cargando...</div>}
      {view==="log"&&!loading&&!err&&(<>
        <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8,marginBottom:14}}>
          {[{l:"Inicios de sesión",v:rows.length,c:C.blue},{l:"Agentes que entraron",v:`${entered}/${agents.length}`,c:C.green},{l:"Sin entrar",v:never.length,c:C.yellow}].map(s=>(
            <div key={s.l} style={{background:`${s.c}12`,border:`1px solid ${s.c}30`,borderRadius:10,padding:"10px 8px",textAlign:"center"}}>
              <div style={{color:s.c,fontWeight:900,fontSize:20}}>{s.v}</div><div style={{color:C.muted,fontSize:10}}>{s.l}</div>
            </div>
          ))}
        </div>
        <Card style={{marginBottom:14}}>
          <div style={{color:C.muted,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:8}}>PERSONAS DISTINTAS POR DÍA</div>
          {Object.keys(perDay).length===0?<div style={{color:C.muted,fontSize:13}}>Sin accesos en este periodo.</div>:Object.entries(perDay).map(([d,set])=>(
            <div key={d} style={{display:"flex",justifyContent:"space-between",padding:"4px 0",fontSize:13}}><span style={{color:C.text}}>{d}</span><span style={{color:C.blue,fontWeight:800}}>{set.size}</span></div>
          ))}
        </Card>
        <div style={{color:C.muted,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:8}}>ÚLTIMOS ACCESOS</div>
        <input value={q} onChange={e=>setQ(e.target.value)} placeholder="🔍 Buscar nombre o game id..." style={{...inp,marginBottom:8}}/>
        {shown.map(r=>(
          <div key={r.id} style={{display:"flex",justifyContent:"space-between",gap:10,padding:"8px 0",borderBottom:`1px solid ${C.border}`}}>
            <div style={{minWidth:0}}><div style={{color:C.text,fontWeight:700,fontSize:13}}>{r.user_name||r.game_id}</div><div style={{color:C.muted,fontSize:11}}>{r.game_id} · {r.user_type==="staff"?"Staff":"Agente"}</div></div>
            <div style={{color:C.muted,fontSize:12,flexShrink:0,textAlign:"right"}}>{new Date(r.logged_in_at).toLocaleString("es-MX",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"})}</div>
          </div>
        ))}
        {never.length>0&&(
          <Card style={{marginTop:14}}>
            <div style={{color:C.yellow,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:8}}>AGENTES QUE NO HAN ENTRADO EN ESTE PERIODO ({never.length})</div>
            <div style={{color:C.muted,fontSize:12,lineHeight:1.7}}>{never.slice(0,80).map(u=>u.game_id||u.name).join(" · ")}{never.length>80?` … y ${never.length-80} más`:""}</div>
          </Card>
        )}
      </>)}
    </div>
  );
}

function CoachingReplyCard({n, user, onDone}){
  const [q1,setQ1]=useState(null);
  const [q2,setQ2]=useState(null);
  const [submitting,setSubmitting]=useState(false);
  const [done,setDone]=useState(false);
  const submit=async()=>{
    if(q1===null||q2===null){alert("Responde ambas preguntas");return;}
    setSubmitting(true);
    try{
      const agentGameId=user.gameId||user.game_id||user.username||"";
      // Resolve the specific session using the notification sender_id (coach UUID)
      // to avoid matching the wrong session when agent has multiple pending sessions.
      let sessions=[];
      if(n.sender_id){
        const coachArr=await sbFetch(`staff_profiles?id=eq.${n.sender_id}&select=game_id`).catch(()=>[]);
        const coachGameId=coachArr?.[0]?.game_id;
        if(coachGameId){
          sessions=await sbFetch(`coaching_sessions?agent_game_id=eq.${encodeURIComponent(agentGameId)}&coach_game_id=eq.${encodeURIComponent(coachGameId)}&status=in.(pending,manager_responded)&order=created_at.desc&limit=1`).catch(()=>[]);
        }
      }
      if(!sessions?.length){
        sessions=await sbFetch(`coaching_sessions?agent_game_id=eq.${encodeURIComponent(agentGameId)}&status=in.(pending,manager_responded)&order=created_at.desc&limit=1`).catch(()=>[]);
      }
      if(sessions&&sessions[0]){
        const s=sessions[0];
        // If manager already confirmed, completing now awards points immediately
        const bothConfirmed=s.manager_confirmed===true&&q1===true&&q2===true;
        await sbFetch(`coaching_sessions?id=eq.${s.id}`,{method:"PATCH",body:JSON.stringify({
          agent_q1:q1===true,agent_q2:q2===true,
          agent_responded_at:new Date().toISOString(),
          status:bothConfirmed?"completed":"agent_responded",
          ...(bothConfirmed?{points_paid:true}:{}),
        })});
        if(bothConfirmed){
          // Award points to coach
          try{
            const coachStaff=await sbFetch(`staff_profiles?game_id=eq.${encodeURIComponent(s.coach_game_id)}&select=id,coins`).catch(()=>[]);
            if(coachStaff?.[0]){
              await sbFetch("staff_points_log",{method:"POST",prefer:"return=minimal",body:JSON.stringify({
                staff_game_id:s.coach_game_id,points:10,source:"coaching_session",
                week:s.week||"",description:`Coaching session completada con ${agentGameId}`,
                status:"approved",reference_id:s.id,created_at:new Date().toISOString(),
              })});
              const logRes=await sbFetch(`staff_points_log?staff_game_id=eq.${encodeURIComponent(s.coach_game_id)}&status=eq.approved&select=points`).catch(()=>[]);
              const total=(logRes||[]).reduce((acc,r)=>acc+(r.points||0),0);
              await sbFetch(`staff_profiles?id=eq.${coachStaff[0].id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({coins:total})});
              await sbFetch("notifications",{method:"POST",prefer:"return=minimal",body:JSON.stringify({
                recipient_id:coachStaff[0].id,
                title:"⭐ Coaching Session completada",
                message:`El agente ${agentGameId} confirmó tu sesión. +10 pts acreditados 🎉`,
                type:"coaching_complete",is_read:false,
              })});
            }
          }catch(e){console.error("[CoachingReply] points award error:",e);}
        } else if(s.manager_game_id){
          // Notify manager that agent responded (session not yet complete)
          const mgStaff=await sbFetch(`staff_profiles?game_id=eq.${encodeURIComponent(s.manager_game_id)}&select=id`).catch(()=>[]);
          if(mgStaff?.[0]?.id){
            await sbFetch("notifications",{method:"POST",prefer:"return=minimal",body:JSON.stringify({
              recipient_id:mgStaff[0].id,
              title:"👔 Verificación de Coaching Session",
              message:`El agente ${agentGameId} respondió la sesión del coach ${s.coach_game_id}. Verifica en Avisos 🔔.`,
              type:"coaching_verify",is_read:false,
            })});
          }
        }
      } else {
        console.warn("[CoachingReply] No unanswered session found for agent:", agentGameId);
      }
      // Mark notif as read
      await sbFetch(`notifications?id=eq.${n.id}`,{method:"PATCH",body:JSON.stringify({is_read:true})});
      setDone(true);
      if(onDone)onDone();
    }catch(e){alert("Error al enviar respuesta");}
    setSubmitting(false);
  };
  if(done)return(<div style={{background:"#dcfce7",border:"1.5px solid #86efac",borderRadius:10,padding:"10px 14px",marginTop:8}}><span style={{color:"#16a34a",fontWeight:700}}>✅ ¡Gracias! Respuestas enviadas.</span></div>);
  const QBtn=({val,selected,onClick,label,color})=>(<button onClick={onClick} style={{flex:1,padding:"8px 0",borderRadius:8,border:`2px solid ${selected===val?color:C.border}`,background:selected===val?color+"22":C.card,color:selected===val?color:C.muted,fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>{label}</button>);
  return(
    <div style={{marginTop:10,padding:"12px 14px",background:`${C.blue}08`,borderRadius:10,border:`1px solid ${C.blue}33`}}>
      <div style={{color:C.text,fontWeight:700,fontSize:13,marginBottom:10}}>📋 Responde estas 2 preguntas:</div>
      <div style={{marginBottom:10}}>
        <div style={{color:C.muted,fontSize:12,marginBottom:6}}>1. ¿Tu coach te dio retroalimentación clara y específica?</div>
        <div style={{display:"flex",gap:8}}><QBtn val={true} selected={q1} onClick={()=>setQ1(true)} label="✓ Sí" color={C.green}/><QBtn val={false} selected={q1} onClick={()=>setQ1(false)} label="✗ No" color={C.red}/></div>
      </div>
      <div style={{marginBottom:12}}>
        <div style={{color:C.muted,fontSize:12,marginBottom:6}}>2. ¿Acordaron un plan de acción concreto?</div>
        <div style={{display:"flex",gap:8}}><QBtn val={true} selected={q2} onClick={()=>setQ2(true)} label="✓ Sí" color={C.green}/><QBtn val={false} selected={q2} onClick={()=>setQ2(false)} label="✗ No" color={C.red}/></div>
      </div>
      <Btn onClick={submit} color={C.blue} disabled={submitting||q1===null||q2===null} style={{width:"100%"}}>{submitting?"Enviando...":"Enviar respuestas"}</Btn>
    </div>
  );
}

function Notifs({user,notifs,onMarkRead,onMarkAll,onRefresh}){
  const [replied,setReplied]=useState({});
  const mine=(notifs||[]).filter(n=>n.recipient_id===user.id||n.toId===user.id).sort((a,b)=>new Date(b.created_at||b.ts)-new Date(a.created_at||a.ts));
  const unread=mine.filter(n=>!n.is_read&&!n.read).length;
  return(<div style={{paddingBottom:100}}>
    <Card style={{marginBottom:14,background:`${C.blue}0e`,border:`1.5px solid ${C.blue}33`}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
        <div><div style={{fontSize:28}}>🔔</div><div style={{color:C.blue,fontWeight:800,fontSize:17}}>Notificaciones</div><div style={{color:C.muted,fontSize:12}}>{unread} sin leer de {mine.length}</div></div>
        {unread>0&&<Btn onClick={onMarkAll} color={C.blue} sm>Todas leidas</Btn>}
      </div>
    </Card>
    {mine.length===0&&<Card style={{textAlign:"center",padding:40}}><div style={{fontSize:48,marginBottom:8}}>📭</div><div style={{color:C.muted}}>No tienes notificaciones aun.</div></Card>}
    {mine.map(n=>{
      const isRead=n.is_read||n.read;
      const isCoaching=n.type==="coaching_session"&&!replied[n.id];
      return(<Card key={n.id} style={{marginBottom:10,border:`1.5px solid ${isRead&&!isCoaching?C.border:C.blue}`,background:isRead&&!isCoaching?C.card:`${C.blue}06`}}>
        <div style={{display:"flex",gap:10,alignItems:"flex-start"}} onClick={()=>{if(!isCoaching)onMarkRead(n.id);}}>
          <div style={{fontSize:28,flexShrink:0}}>{n.emoji||"📢"}</div>
          <div style={{flex:1}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
              <div style={{color:C.text,fontWeight:700,fontSize:14}}>{n.title}</div>
              {!isRead&&<div style={{width:8,height:8,borderRadius:"50%",background:C.blue,flexShrink:0,marginTop:4}}/>}
            </div>
            <div style={{color:C.text,fontSize:13,lineHeight:1.55,marginBottom:4}}>{n.message||n.body}</div>
          </div>
        </div>
        {isCoaching&&<CoachingReplyCard n={n} user={user} onDone={()=>{setReplied(p=>({...p,[n.id]:true}));onMarkRead(n.id);if(onRefresh)onRefresh();}}/>}
      </Card>);
    })}
  </div>);}

function Info(){
  const secs=[
    {icon:"📊",color:C.blue,title:"PUNTOS SEMANALES (se convierten en coins)",items:[`QA: superas meta=${KPI_FULL.qa}, igualas=${kpiMid(KPI_FULL.qa)}, debajo=0`,`AHT: mejor que meta=${KPI_FULL.aht}, igualas=${kpiMid(KPI_FULL.aht)}, peor=0`,`Attendance: perfecta=${KPI_FULL.att}, 1 tardanza=${kpiMid(KPI_FULL.att)}, falta o 2 tardanzas=0`,`Máximo por semana: ${KPI_WEEK_MAX} coins`,"Las semanas excusadas (vacaciones, incapacidad) no cuentan a favor ni en contra"]},
    {icon:"🔥",color:C.red,title:"BONO DE RACHA",items:[`${STREAK_BONUS.weeks} semanas seguidas en meta (${STREAK_MIN_PTS} o más de ${KPI_WEEK_MAX}) = +${STREAK_BONUS.coins} coins`,"Se paga por bloques de 3 y el conteo empieza de nuevo después de cada bono","Una semana fuera de meta reinicia el conteo","Se paga al cargar los resultados de la semana, y recibes un aviso"]},
    {icon:"🎉",color:C.green,title:"ACTIVIDADES, KUDOS Y MÁS",items:["Actividades: cada una tiene sus coins fijos y no cambian; te registras y tu coach confirma tu participación","Kudo = 1 coin y Gold Kudo = 5 coins","Referido enviado = 1 coin; si es contratado = 5 coins en total","Riddles y Tasks aprobados suman coins","Un admin puede darte un bonus extraordinario por algo fuera de lo normal"]},
    {icon:"🪙",color:C.gold,title:"SALDO Y GANADOS",items:["Saldo = lo que puedes gastar ahora","Ganados = todo lo que has sumado este trimestre; no baja cuando gastas","Los coins se reinician al empezar cada trimestre"]},
    {icon:"🎁",color:C.purple,title:"TIENDA Y CATEGORÍAS",items:["Los premios están en 3 categorías según su valor","Categoría 1: para todos","Categoría 2: se abre con "+CATEGORY_GATES[2]+" coins ganados en el trimestre","Categoría 3: se abre con "+CATEGORY_GATES[3]+" coins ganados en el trimestre","Cada premio tiene pocas piezas: se lo lleva quien lo canjee primero","Puedes hacer hasta "+MAX_REDEMPTIONS+" canjes por trimestre; un admin puede desbloquearte más"]},
  ];
  return(
    <div style={{paddingBottom:100}}>
      <Card style={{marginBottom:14,background:`linear-gradient(135deg,${C.blue},${C.purple})`,border:"none",textAlign:"center"}}>
        <div style={{fontSize:36}}>📖</div>
        <div style={{color:"#fff",fontWeight:800,fontSize:20}}>COMO FUNCIONA</div>
        <div style={{color:"rgba(255,255,255,0.6)",fontSize:12}}>Score · Coins · Niveles · Tienda</div>
      </Card>
      {secs.map(s=>(
        <Card key={s.title} style={{marginBottom:12,borderLeft:`4px solid ${s.color}`}}>
          <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:12}}>
            <div style={{fontSize:26}}>{s.icon}</div>
            <div style={{color:s.color,fontWeight:800,fontSize:15}}>{s.title}</div>
          </div>
          {s.items.map((item,i)=>(
            <div key={i} style={{display:"flex",gap:8,marginBottom:7,alignItems:"flex-start"}}>
              <div style={{width:20,height:20,borderRadius:"50%",background:`${s.color}18`,border:`1px solid ${s.color}44`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:10,fontWeight:800,color:s.color,flexShrink:0,marginTop:1}}>{i+1}</div>
              <div style={{color:C.text,fontSize:13,lineHeight:1.55}}>{item}</div>
            </div>
          ))}
        </Card>
      ))}
    </div>
  );
}

function Profile({user,onUpdate,toast,shop,weeklyMetrics,riddleAnswers,taskSubmissions,riddleCount,taskCount,coinSettings={},wallet,activityRegistrations=[]}){
  const [av,setAv]=useState(user.avatar||{base:"b1",hair:null,accessory:null,outfit:null,background:null});
  const [tab,setTab]=useState("edit");const [saving,setSaving]=useState(false);
  const sc=calcScoreCoins(weeklyMetrics,riddleAnswers,taskSubmissions,user.kudos,user.gold_kudos,user.referrals,coinSettings,activityRegistrations);
  const coins=wallet?wallet.balance:sc.coins;
  const types=["hair","accessory","outfit","background"];
  const tl={hair:"Cabello",accessory:"Accesorios",outfit:"Ropa",background:"Fondo"};
  const isOwned=id=>(user.ownedItems||[]).includes(id);
  const equipped=item=>av[item.type]===item.id;
  const equip=item=>{if(!isOwned(item.id)){toast("Compra este item primero");return;}setAv(p=>({...p,[item.type]:p[item.type]===item.id?null:item.id}));};
  const saveAv=async()=>{setSaving(true);try{await db.updateUser(user.id,{avatar_accessories:av});onUpdate({...user,avatar:av});toast("Avatar guardado!");}catch(e){toast("Error al guardar avatar");}setSaving(false);};
  const buy=async(item)=>{
    try{
      const freshArr=await sbFetch(`profiles?id=eq.${user.id}&select=coins,owned_items`).catch(()=>null);
      const fresh=freshArr?.[0];
      const freshCoins=fresh?.coins||coins;
      if(freshCoins<item.pts){toast("No tienes suficientes coins");return;}
      const newOwned=[...(fresh?.owned_items||user.ownedItems||[]),item.id];
      await db.updateUser(user.id,{owned_items:newOwned,coins:freshCoins-item.pts});
      onUpdate({...user,ownedItems:newOwned,coins:freshCoins-item.pts});
      toast(`${item.label} comprado! -${item.pts} 🪙`);
    }catch(e){toast("Error al comprar item");}
  };
  const myKudos=(user.kudosLog||[]).sort((a,b)=>new Date(b.created_at||b.ts)-new Date(a.created_at||a.ts));
  return(
    <div style={{paddingBottom:100}}>
      <Card style={{marginBottom:14,textAlign:"center"}}>
        <div style={{display:"flex",justifyContent:"center",marginBottom:10}}><Av av={av} sz={100} shop={shop}/></div>
        <div style={{color:C.text,fontWeight:800,fontSize:18}}>{user.name}</div>
        {/* Coins */}
        <div style={{display:"flex",justifyContent:"center",gap:12,marginTop:12}}>
          <div style={{background:`${C.gold}10`,border:`1px solid ${C.gold}30`,borderRadius:10,padding:"8px 14px",textAlign:"center"}}>
            <div style={{display:"flex",alignItems:"center",gap:4}}>
              <span style={{fontSize:14}}>🪙</span>
              <span style={{color:C.gold,fontWeight:900,fontSize:18}}>{coins}</span>
            </div>
            <div style={{color:C.muted,fontSize:10,letterSpacing:0.5}}>COINS</div>
          </div>
          <div style={{textAlign:"center",padding:"8px 14px"}}>
            <div style={{color:C.red,fontWeight:900,fontSize:18}}>{user.perfectMonths||0} ★</div>
            <div style={{color:C.muted,fontSize:10}}>PERF.</div>
          </div>
        </div>
      </Card>

      {myKudos.length>0&&(
        <Card style={{marginBottom:14}}>
          <div style={{color:C.muted,fontSize:11,letterSpacing:2,marginBottom:12}}>MIS KUDOS RECIBIDOS</div>
          {myKudos.slice(0,6).map((k,i)=>(
            <div key={i} style={{display:"flex",gap:10,alignItems:"flex-start",marginBottom:10,paddingBottom:10,borderBottom:i<Math.min(myKudos.length,6)-1?`1px solid ${C.border}`:"none"}}>
              <div style={{fontSize:24,flexShrink:0}}>{k.gold||k.points_given>=5?"🌟":"👏"}</div>
              <div style={{flex:1}}>
                <div style={{color:C.text,fontWeight:700,fontSize:13}}>{k.gold||k.points_given>=5?"Gold Kudo (+5 coins)":"Kudo (+1 coin)"}</div>
                <div style={{color:C.muted,fontSize:12,marginTop:2,fontStyle:"italic"}}>"{k.reason}"</div>
              </div>
            </div>
          ))}
        </Card>
      )}

      <div style={{display:"flex",gap:8,marginBottom:14,overflowX:"auto",paddingBottom:2}}>
        {["edit","base","shop"].map(t=>(
          <button key={t} onClick={()=>setTab(t)} style={{padding:"8px 15px",borderRadius:9,border:`1.5px solid ${tab===t?C.blue:C.border}`,background:tab===t?`${C.blue}12`:"#fff",color:tab===t?C.blue:C.muted,fontWeight:700,fontSize:12,cursor:"pointer",whiteSpace:"nowrap",fontFamily:"inherit"}}>
            {{edit:"Equipar",base:"Base",shop:"Tienda Avatar"}[t]}
          </button>
        ))}
      </div>

      {tab==="base"&&(<Card><div style={{color:C.muted,fontSize:11,letterSpacing:2,marginBottom:12}}>ELIGE TU BASE (GRATIS)</div><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>{BASES.map(b=><div key={b.id} onClick={()=>setAv(p=>({...p,base:b.id}))} style={{padding:13,borderRadius:12,border:`2px solid ${av.base===b.id?C.blue:C.border}`,background:av.base===b.id?`${C.blue}0e`:C.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:36}}>{b.emoji}</div><div style={{color:C.text,fontWeight:700,fontSize:13,marginTop:5}}>{b.label}</div><div style={{color:C.green,fontSize:11}}>Gratis</div></div>)}</div><Btn onClick={saveAv} disabled={saving} color={C.blue} style={{width:"100%",padding:11,marginTop:12}}>{saving?"Guardando...":"GUARDAR"}</Btn></Card>)}

      {tab==="edit"&&(<Card><div style={{color:C.muted,fontSize:11,letterSpacing:2,marginBottom:12}}>EQUIPAR ITEMS COMPRADOS</div>{types.map(type=>(<div key={type} style={{marginBottom:14}}><div style={{color:C.text,fontWeight:700,fontSize:12,marginBottom:7}}>{tl[type]}</div><div style={{display:"flex",gap:8,overflowX:"auto",paddingBottom:4}}><div onClick={()=>setAv(p=>({...p,[type]:null}))} style={{flexShrink:0,padding:"7px 13px",borderRadius:9,border:`1.5px solid ${!av[type]?C.red:C.border}`,background:!av[type]?"#fee2e2":C.bg,cursor:"pointer",fontSize:12,color:!av[type]?C.red:C.muted,fontWeight:700}}>Ninguno</div>{shop.filter(i=>i.type===type).map(item=>(<div key={item.id} onClick={()=>equip(item)} style={{flexShrink:0,padding:"7px 10px",borderRadius:9,border:`1.5px solid ${equipped(item)?C.blue:isOwned(item.id)?C.border:"#e5e7eb"}`,background:equipped(item)?`${C.blue}12`:isOwned(item.id)?C.bg:"#f9fafb",cursor:"pointer",textAlign:"center",minWidth:62,opacity:isOwned(item.id)?1:0.45}}><div style={{fontSize:20}}>{item.emoji}</div><div style={{color:C.text,fontSize:10,fontWeight:600}}>{item.label}</div>{!isOwned(item.id)&&<div style={{color:C.muted,fontSize:9}}>🔒</div>}</div>))}</div></div>))}<Btn onClick={saveAv} disabled={saving} color={C.blue} style={{width:"100%",padding:11,marginTop:4}}>{saving?"Guardando...":"GUARDAR AVATAR"}</Btn></Card>)}

      {tab==="shop"&&(
        <div>
          <Card style={{marginBottom:10,background:`${C.gold}08`,border:`1px solid ${C.gold}30`}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
              <div style={{color:C.text,fontWeight:700}}>Tus coins para avatar</div>
              <div style={{display:"flex",alignItems:"center",gap:4}}>
                <span style={{fontSize:18}}>🪙</span>
                <span style={{color:C.gold,fontWeight:900,fontSize:20}}>{coins}</span>
              </div>
            </div>
          </Card>
          {types.map(type=>(
            <Card key={type} style={{marginBottom:12}}>
              <div style={{color:C.muted,fontSize:11,letterSpacing:2,marginBottom:10}}>{tl[type].toUpperCase()}</div>
              {shop.filter(i=>i.type===type).map(item=>{
                const owned=isOwned(item.id);const canBuy=coins>=item.pts;
                return(
                  <div key={item.id} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 11px",borderRadius:10,border:`1.5px solid ${owned?"#86efac":C.border}`,background:owned?C.greenBg:C.bg,marginBottom:7}}>
                    <div style={{fontSize:26,flexShrink:0}}>{item.emoji}</div>
                    <div style={{flex:1}}>
                      <div style={{color:C.text,fontWeight:700,fontSize:13}}>{item.label}</div>
                      {owned?<Tag color={C.green}>En posesion</Tag>:<div style={{display:"flex",alignItems:"center",gap:3,marginTop:2}}><span style={{fontSize:12}}>🪙</span><Tag color={canBuy?C.gold:C.muted}>{item.pts}</Tag></div>}
                    </div>
                    {!owned&&<Btn onClick={()=>buy(item)} disabled={!canBuy} color={C.gold} sm>Comprar</Btn>}
                  </div>
                );
              })}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function PrizesTab({prizes,setPrizes,pf,setPf,addPrize,updPz,toast,inp}){
  const [editingId,setEditingId]=useState(null);
  const [ef,setEf]=useState({name:"",emoji:"",pts:0,stock:0,minLevel:1,description:""});
  const [stock0,setStock0]=useState(0);

  const startEdit=(p)=>{
    setEditingId(p.id);
    setStock0(p.stock??0);
    setEf({name:p.name||"",emoji:p.emoji||"🎁",pts:p.points_cost||p.pts||0,stock:p.stock??0,minLevel:p.min_level||1,description:p.description||""});
  };
  const saveEdit=async(id)=>{
    try{
      await sbFetch(`reward_catalog?id=eq.${id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({name:ef.name.trim(),emoji:ef.emoji,points_cost:Number(ef.pts)||0,coins_cost:Number(ef.pts)||0,min_level:Number(ef.minLevel)||1,description:ef.description.trim()||null})});
      await applyStockEdit(id,Number(stock0),Number(ef.stock));
      const updated=await sbFetch("reward_catalog?is_active=eq.true&order=created_at.desc").catch(()=>[]);
      setPrizes(updated||[]);
      setEditingId(null);
      toast("Premio actualizado ✓");
    }catch(e){toast("Error al guardar");}
  };
  const deletePrize=async(id,name)=>{
    if(!window.confirm(`¿Desactivar "${name}"? Dejará de aparecer en la tienda pero los canjes existentes se conservan.`))return;
    try{
      await sbFetch(`reward_catalog?id=eq.${id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({is_active:false})});
      const updated=await db.getPrizes();
      setPrizes(updated||[]);
      toast(`"${name}" desactivado`);
    }catch(e){toast("Error al desactivar: "+(e?.message||"ver consola"));console.error(e);}
  };

  return(<div>
    <Card style={{marginBottom:14,border:`1.5px solid ${C.blue}33`}}>
      <div style={{color:C.blue,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:12}}>NUEVO PREMIO</div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
        <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>NOMBRE</div><input value={pf.name} onChange={e=>setPf(p=>({...p,name:e.target.value}))} style={inp} placeholder="Nombre del premio"/></div>
        <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>EMOJI</div><input value={pf.emoji} onChange={e=>setPf(p=>({...p,emoji:e.target.value}))} style={inp}/></div>
        <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>COINS 🪙</div><input type="number" value={pf.pts} onChange={e=>setPf(p=>({...p,pts:+e.target.value}))} style={inp}/></div>
        <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>STOCK (-1 = ilimitado)</div><input type="number" value={pf.stock} onChange={e=>setPf(p=>({...p,stock:+e.target.value}))} style={inp}/></div>
        <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>CATEGORÍA</div><select value={pf.minLevel} onChange={e=>setPf(p=>({...p,minLevel:+e.target.value}))} style={inp}><option value={1}>Categoría 1 · para todos</option><option value={2}>Categoría 2 · se abre con {CATEGORY_GATES[2]} ganados</option><option value={3}>Categoría 3 · se abre con {CATEGORY_GATES[3]} ganados</option></select></div>
        <div style={{gridColumn:"1/-1"}}><div style={{color:C.muted,fontSize:10,marginBottom:3}}>TÉRMINOS Y CONDICIONES</div><textarea value={pf.description} onChange={e=>setPf(p=>({...p,description:e.target.value}))} rows={3} placeholder="Condiciones de uso, restricciones, vigencia..." style={{...inp,resize:"vertical",height:"auto",lineHeight:1.5}}/></div>
      </div>
      <Btn onClick={addPrize} color={C.blue} style={{width:"100%",padding:11}}>AÑADIR PREMIO</Btn>
    </Card>

    {prizes.map(p=>(
      <Card key={p.id} style={{marginBottom:10,border:editingId===p.id?`1.5px solid ${C.blue}`:undefined}}>
        {editingId===p.id?(
          <div>
            <div style={{color:C.blue,fontSize:11,fontWeight:700,letterSpacing:1,marginBottom:10}}>EDITAR PREMIO</div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:10}}>
              <div style={{gridColumn:"1/-1"}}><div style={{color:C.muted,fontSize:10,marginBottom:3}}>NOMBRE</div><input value={ef.name} onChange={e=>setEf(p=>({...p,name:e.target.value}))} style={inp}/></div>
              <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>EMOJI</div><input value={ef.emoji} onChange={e=>setEf(p=>({...p,emoji:e.target.value}))} style={{...inp,textAlign:"center",fontSize:18}}/></div>
              <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>COINS 🪙</div><input type="number" value={ef.pts} onChange={e=>setEf(p=>({...p,pts:e.target.value}))} style={inp}/></div>
              <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>STOCK (-1 = ilimitado)</div><input type="number" value={ef.stock} onChange={e=>setEf(p=>({...p,stock:e.target.value}))} style={inp}/></div>
              <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>CATEGORÍA</div><select value={ef.minLevel} onChange={e=>setEf(p=>({...p,minLevel:+e.target.value}))} style={inp}><option value={1}>Categoría 1 · para todos</option><option value={2}>Categoría 2 · se abre con {CATEGORY_GATES[2]} ganados</option><option value={3}>Categoría 3 · se abre con {CATEGORY_GATES[3]} ganados</option></select></div>
              <div style={{gridColumn:"1/-1"}}><div style={{color:C.muted,fontSize:10,marginBottom:3}}>TÉRMINOS Y CONDICIONES</div><textarea value={ef.description} onChange={e=>setEf(p=>({...p,description:e.target.value}))} rows={3} placeholder="Condiciones de uso, restricciones, vigencia..." style={{...inp,resize:"vertical",height:"auto",lineHeight:1.5}}/></div>
            </div>
            <div style={{display:"flex",gap:8}}>
              <Btn onClick={()=>saveEdit(p.id)} color={C.green} style={{flex:1,padding:10}}>💾 Guardar</Btn>
              <Btn onClick={()=>setEditingId(null)} color={C.muted} style={{flex:1,padding:10}}>Cancelar</Btn>
            </div>
          </div>
        ):(
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <div style={{fontSize:30,flexShrink:0}}>{p.emoji||"🎁"}</div>
            <div style={{flex:1,minWidth:0}}>
              <div style={{color:C.text,fontWeight:700}}>{p.name}</div>
              {p.description&&<div style={{color:C.muted,fontSize:11,marginTop:2,lineHeight:1.4}}>{p.description}</div>}
              <div style={{display:"flex",alignItems:"center",gap:6,marginTop:4,flexWrap:"wrap"}}>
                <span style={{fontSize:12}}>🪙</span>
                <span style={{color:C.gold,fontWeight:700,fontSize:13}}>{p.points_cost||p.pts} coins</span>
                <Tag color={C.purple}>Categoría {Math.min(3,p.min_level||1)}</Tag>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:6,marginTop:6}}>
                <span style={{color:C.muted,fontSize:11,flexShrink:0}}>Stock:</span>
                <span style={{color:p.stock===0?C.red:C.text,fontWeight:700,fontSize:13}}>{p.stock===-1?"∞ Ilimitado":p.stock}</span>
              </div>
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:5,flexShrink:0}}>
              <Btn onClick={()=>startEdit(p)} color={C.blue} sm>✏️ Editar</Btn>
              <Btn onClick={()=>deletePrize(p.id,p.name)} color={C.red} sm>🗑️ Eliminar</Btn>
            </div>
          </div>
        )}
      </Card>
    ))}
  </div>);
}

function CoinsTab({allUsers,coinSettings,onSaveCoinSettings,resetAllPoints,reloadUsers,toast,inp}){
  const [calcCoins,setCalcCoins]=useState(null);
  const [loading,setLoading]=useState(false);
  const [syncing,setSyncing]=useState(false);

  const loadCalcCoins=async()=>{
    setLoading(true);
    try{
      const [kpiData,riddleData,taskData,activityData,bonusData]=await Promise.all([
        sbAll("weekly_metrics?select=game_id,qa_pts,aht_pts,attendance_pts&order=id.asc").catch(()=>[]),
        sbAll("agent_riddle_answers?approved=eq.true&select=game_id&order=id.asc").catch(()=>[]),
        sbAll("agent_task_submissions?approved=eq.true&select=game_id&order=id.asc").catch(()=>[]),
        sbAll("activity_registrations?status=eq.approved&select=game_id,points_awarded&order=id.asc").catch(()=>[]),
        sbAll("coin_bonuses?select=game_id,coins&order=id.asc").catch(()=>[]),
      ]);
      const kpiMap={};
      (kpiData||[]).forEach(r=>{kpiMap[r.game_id]=(kpiMap[r.game_id]||0)+(r.qa_pts||0)+(r.aht_pts||0)+(r.attendance_pts||0);});
      const riddleMap={};
      (riddleData||[]).forEach(r=>{riddleMap[r.game_id]=(riddleMap[r.game_id]||0)+1;});
      const taskMap={};
      (taskData||[]).forEach(t=>{taskMap[t.game_id]=(taskMap[t.game_id]||0)+1;});
      const activityMap={};
      (activityData||[]).forEach(a=>{activityMap[a.game_id]=(activityMap[a.game_id]||0)+(a.points_awarded||0);});
      (bonusData||[]).forEach(b=>{activityMap[b.game_id]=(activityMap[b.game_id]||0)+(b.coins||0);});
      const rc=coinSettings?.riddle_coins??2;
      const tc=coinSettings?.task_coins??2;
      const map={};
      allUsers.filter(u=>u.active).forEach(u=>{
        const kpi=kpiMap[u.game_id]||0;
        const kudosCoins=(u.kudos||0)+(u.gold_kudos||0)*5;
        const refCoins=(u.referrals||[]).reduce((s,r)=>s+(r.approved?5:1),0);
        map[u.game_id]=kpi+(riddleMap[u.game_id]||0)*rc+(taskMap[u.game_id]||0)*tc+kudosCoins+refCoins+(activityMap[u.game_id]||0);
      });
      setCalcCoins(map);
    }catch(e){console.error(e);}
    setLoading(false);
  };

  const syncAll=async()=>{
    if(!calcCoins)return;
    if(!window.confirm("Esto actualizará los coins de TODOS los agentes al valor calculado basado en su desempeño. ¿Continuar?"))return;
    setSyncing(true);
    try{
      const active=allUsers.filter(u=>u.active&&calcCoins[u.game_id]!==undefined);
      for(const u of active){
        await sbFetch(`profiles?id=eq.${u.id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({coins:calcCoins[u.game_id]})});
      }
      await reloadUsers();
      toast("✓ Coins sincronizados para todos los agentes");
    }catch(e){toast("Error al sincronizar coins");}
    setSyncing(false);
  };

  const sorted=(calcCoins
    ?allUsers.filter(u=>u.active).map(u=>({...u,displayCoins:calcCoins[u.game_id]??u.coins??0})).sort((a,b)=>b.displayCoins-a.displayCoins)
    :allUsers.filter(u=>u.active).map(u=>({...u,displayCoins:u.coins||0})).sort((a,b)=>b.displayCoins-a.displayCoins)
  );

  return(<div>
    <CoinSettingsCard coinSettings={coinSettings} onSave={onSaveCoinSettings} inp={inp}/>
    {/* "Reiniciar coins (trimestral)" se quitó de aquí: el saldo del agente se calcula
        en vivo desde todo el historial (KPI+riddles+tasks+kudos+referidos), así que la
        única forma real de ponerlo en 0 es borrar esas mismas fuentes — exactamente lo
        que ya hace "Reiniciar Puntos" abajo. Tener dos botones idénticos con nombres
        distintos solo confundía al admin. Si en el futuro se quiere un reset de coins
        independiente del historial de KPI/nivel (p.ej. trimestral sin tocar la
        temporada completa), eso necesita un saldo con fecha de corte propio — ver el
        doc de rediseño, sección "Qué va faltando decidir/diseñar". */}
    <Card style={{marginBottom:14,background:`${C.red}08`,border:`1.5px solid ${C.red}30`}}>
      <div style={{fontSize:24,marginBottom:8}}>📊</div>
      <div style={{color:C.text,fontWeight:800,fontSize:16,marginBottom:4}}>Iniciar nuevo trimestre (reinicia coins)</div>
      <div style={{color:C.muted,fontSize:13,marginBottom:16,lineHeight:1.6}}>
        Guarda primero una copia del historial de cada agente y luego borra las métricas semanales (KPI), riddles, tasks, kudos, referidos, actividades y bonus — esto pone su saldo de coins en 0. Los canjes se conservan como historial.<br/>
        Úsalo al iniciar un nuevo trimestre. <strong style={{color:C.red}}>No se puede deshacer.</strong>
      </div>
      <Btn onClick={resetAllPoints} color={C.red} style={{width:"100%",padding:12}}>⚠️ INICIAR NUEVO TRIMESTRE</Btn>
    </Card>

    <Card>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
        <div style={{color:C.muted,fontSize:11,letterSpacing:2,fontWeight:700}}>COINS POR AGENTE {calcCoins?"(CALCULADO)":"(GUARDADO EN DB)"}</div>
        <div style={{display:"flex",gap:6}}>
          <Btn onClick={loadCalcCoins} disabled={loading} color={C.blue} sm>{loading?"Calculando...":"🔄 Calcular"}</Btn>
          {calcCoins&&<Btn onClick={syncAll} disabled={syncing} color={C.green} sm>{syncing?"Sync...":"💾 Sincronizar DB"}</Btn>}
        </div>
      </div>
      {!calcCoins&&<div style={{color:C.muted,fontSize:12,marginBottom:12}}>Presiona "Calcular" para ver el total real de cada agente (KPI + Riddles + Tasks + Kudos).</div>}
      {sorted.slice(0,30).map(u=>(
        <div key={u.id} style={{display:"flex",alignItems:"center",gap:10,marginBottom:10,paddingBottom:10,borderBottom:`1px solid ${C.border}`}}>
          <Av av={u.avatar} sz={36} shop={DEFAULT_SHOP}/>
          <div style={{flex:1}}>
            <div style={{color:C.text,fontWeight:700,fontSize:13}}>{u.name}</div>
            <div style={{color:C.muted,fontSize:11}}>{u.game_id}</div>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:4}}>
            <span style={{fontSize:14}}>🪙</span>
            <span style={{color:C.gold,fontWeight:900,fontSize:16}}>{u.displayCoins}</span>
            {calcCoins&&u.coins!==u.displayCoins&&<span style={{fontSize:10,color:C.muted}}>(DB:{u.coins||0})</span>}
          </div>
        </div>
      ))}
    </Card>
  </div>);
}

function CoinSettingsCard({coinSettings,onSave,inp}){
  const [rc,setRc]=useState(coinSettings?.riddle_coins??2);
  const [tc,setTc]=useState(coinSettings?.task_coins??2);
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState(false);
  const save=async()=>{
    if(!onSave)return;
    setSaving(true);
    await onSave({riddle_coins:Number(rc)||2,task_coins:Number(tc)||2});
    setSaved(true);setTimeout(()=>setSaved(false),2500);
    setSaving(false);
  };
  return(
    <Card style={{marginBottom:14,background:`${C.blue}06`,border:`1.5px solid ${C.blue}22`}}>
      <div style={{color:C.blue,fontWeight:800,fontSize:15,marginBottom:4}}>⚙️ Configuración de Coins</div>
      <div style={{color:C.muted,fontSize:12,marginBottom:14}}>Define cuántos coins gana un agente por cada actividad aprobada.</div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:14}}>
        <div>
          <div style={{color:C.muted,fontSize:11,fontWeight:700,marginBottom:5}}>🧩 COINS POR RIDDLE</div>
          <input type="number" min={0} max={50} value={rc} onChange={e=>setRc(e.target.value)} style={{...inp,fontWeight:700,fontSize:16,textAlign:"center"}}/>
        </div>
        <div>
          <div style={{color:C.muted,fontSize:11,fontWeight:700,marginBottom:5}}>📋 COINS POR TASK</div>
          <input type="number" min={0} max={50} value={tc} onChange={e=>setTc(e.target.value)} style={{...inp,fontWeight:700,fontSize:16,textAlign:"center"}}/>
        </div>
      </div>
      <Btn onClick={save} disabled={saving} color={saved?C.green:C.blue} style={{width:"100%",padding:11}}>
        {saving?"Guardando...":(saved?"✓ Guardado":"Guardar configuración")}
      </Btn>
    </Card>
  );
}

function UtilizationTab({allUsers,allRedemptions}){
  const active=allUsers.filter(u=>u.active);
  const totalUsers=active.length||1;
  const canjeSt={pending:0,approved:0,delivered:0,cancelled:0};
  (allRedemptions||[]).forEach(r=>{if(r.status in canjeSt)canjeSt[r.status]++;});
  const totalCanjes=(allRedemptions||[]).length||1;
  const totalCoins=active.reduce((s,u)=>s+(u.coins||0),0);
  const avgCoins=active.length?Math.round(totalCoins/active.length):0;
  const statItems=[
    {label:"Agentes activos",val:active.length,color:C.blue,icon:"👤"},
    {label:"Canjes totales",val:(allRedemptions||[]).length,color:C.green,icon:"📦"},
    {label:"Coins en circulación",val:totalCoins,color:C.gold||"#f59e0b",icon:"🪙"},
    {label:"Promedio coins",val:avgCoins,color:C.purple,icon:"📈"},
  ];
  const canjeItems=[
    {label:"Pendiente",count:canjeSt.pending,color:C.yellow},
    {label:"Aprobado",count:canjeSt.approved,color:C.green},
    {label:"Entregado",count:canjeSt.delivered,color:C.blue},
    {label:"Cancelado",count:canjeSt.cancelled,color:C.red},
  ];
  return(
    <div>
      <Card style={{marginBottom:14,background:`${C.blue}08`,border:`1.5px solid ${C.blue}20`}}>
        <div style={{color:C.blue,fontWeight:800,fontSize:14,marginBottom:2}}>📊 Visualizador de Utilización</div>
        <div style={{color:C.muted,fontSize:12}}>Métricas de adopción de la plataforma</div>
      </Card>
      <Card style={{marginBottom:10}}>
        <div style={{fontWeight:700,fontSize:13,color:C.text,marginBottom:10}}>👥 Resumen General</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
          {statItems.map(({label,val,color,icon})=>(
            <div key={label} style={{background:`${color}15`,borderRadius:10,padding:"10px 12px",border:`1px solid ${color}30`}}>
              <div style={{fontSize:20}}>{icon}</div>
              <div style={{fontSize:22,fontWeight:900,color:color}}>{val}</div>
              <div style={{fontSize:10,color:C.muted,fontWeight:600}}>{label}</div>
            </div>
          ))}
        </div>
      </Card>
      <Card style={{marginBottom:10}}>
        <div style={{fontWeight:700,fontSize:13,color:C.text,marginBottom:10}}>📦 Estado de Canjes</div>
        {canjeItems.map(({label,count,color})=>{
          const pct=Math.round(count/totalCanjes*100);
          return(
            <div key={label} style={{marginBottom:8}}>
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:3}}>
                <span style={{fontSize:12,color:C.text,fontWeight:600}}>{label}</span>
                <span style={{fontSize:12,color:color,fontWeight:800}}>{count} ({pct}%)</span>
              </div>
              <div style={{background:C.border,borderRadius:4,height:10,overflow:"hidden"}}>
                <div style={{width:`${pct}%`,height:"100%",background:color,borderRadius:4,transition:"width 0.5s"}}/>
              </div>
            </div>
          );
        })}
      </Card>
    </div>
  );
}

function AdminPanel({cu,allUsers,setAllUsers,prizes,setPrizes,shop,notifs,setNotifs,toast,reloadUsers,riddleCount,taskCount,bulletin,setBulletin,allStaff=[],coinSettings={},onSaveCoinSettings}){
  const [tab,setTab]=useState("users");const isSA=cu.role==="superadmin";
  const inp={width:"100%",border:`1.5px solid ${C.border}`,borderRadius:8,padding:"9px 11px",fontSize:13,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:C.bg,color:C.text};
  const blank={name:"",password:"",role:"user",project:"Campaign K",gameId:""};
  const [form,setForm]=useState(blank);const [filter,setFilter]=useState("active");
  const [resetId,setResetId]=useState(null);const [newPw,setNewPw]=useState("");
  const [campaignEditId,setCampaignEditId]=useState(null);const [campaignEditVal,setCampaignEditVal]=useState("");
  const [delConfirm,setDelConfirm]=useState(null);const [loading,setLoading]=useState(false);
  const [promoteId,setPromoteId]=useState(null);const [promoteRole,setPromoteRole]=useState("team_coach");

  const createUser=async()=>{
    if(!form.name.trim()||!form.password.trim()){toast("Completa nombre y contrasena");return;}
    if(allUsers.find(u=>u.name.toLowerCase()===form.name.toLowerCase())){toast("Error: ese nombre ya existe");return;}
    if(form.gameId.trim()&&allUsers.find(u=>u.game_id===form.gameId.trim())){toast("Error: ese Game ID ya existe");return;}
    setLoading(true);
    try{
      await db.createUser({username:form.name.trim(),full_name:form.name.trim(),password_hash:form.password,role:form.role==="user"?"usuario":form.role,team:form.project,is_active:true,level:1,game_id:form.gameId.trim()||form.name.trim(),coins:0});
      await reloadUsers();setForm(blank);toast(`Usuario ${form.name} creado`);
    }catch(e){toast("Error al crear usuario: "+e.message);}
    setLoading(false);
  };

  const toggleActive=async(u)=>{try{await db.updateUser(u.id,{is_active:!u.active});await reloadUsers();toast(u.active?"Usuario desactivado":"Usuario activado");}catch(e){toast("Error");}};
  const savePw=async(u)=>{if(!newPw.trim()||newPw.trim().length<4){toast("Minimo 4 caracteres");return;}try{await db.updateUser(u.id,{password_hash:newPw.trim(),needs_pw_change:true,temp_pw:newPw.trim()});await reloadUsers();setResetId(null);setNewPw("");toast("Contrasena temporal asignada.");}catch(e){toast("Error");}};
  const saveCampaign=async(u)=>{try{await db.updateUser(u.id,{team:campaignEditVal.trim()||null});await reloadUsers();setCampaignEditId(null);setCampaignEditVal("");toast(`Campaña de ${u.name} actualizada`);}catch(e){toast("Error al guardar campaña");}};
  // Same "promote" the Excel upload offers for an absent agent, but reachable
  // any day from here — closes/deactivates the agent account and opens a
  // staff one with the chosen role, without waiting for the next Excel.
  const promoteToStaff=async(u)=>{
    try{
      await db.updateUser(u.id,{is_active:false});
      await sbFetch("staff_profiles",{method:"POST",body:JSON.stringify({
        game_id:u.game_id||u.name, username:u.game_id||u.name, full_name:u.name,
        password_hash:"Centris2026", needs_pw_change:true, temp_pw:"Centris2026",
        role:promoteRole, project:u.project||"", is_active:true, level:1, coins:0,
      })});
      await reloadUsers();setPromoteId(null);
      toast(`${u.name} promovido a Staff (${STAFF_ROLES[promoteRole]||promoteRole})`);
    }catch(e){toast("Error al promover: "+e.message);}
  };

  const [kf,setKf]=useState({toId:"",gold:false,reason:""});
  const sendKudo=async()=>{
    if(!kf.toId||!kf.reason.trim()){toast("Completa todos los campos");return;}
    const target=allUsers.find(u=>u.id===kf.toId);if(!target)return;
    try{
      const pts=kf.gold?5:1;
      await db.createKudo({from_user_id:cu.id,to_user_id:target.id,reason:kf.reason,category:"general",points_given:pts});
      await db.updateUser(target.id,{kudos:(target.kudos||0)+(kf.gold?0:1),gold_kudos:(target.gold_kudos||0)+(kf.gold?1:0)});
      await db.createNotif({recipient_id:target.id,sender_id:cu.id,title:kf.gold?"Recibiste un Gold Kudo! 🌟":"Recibiste un Kudo! 👏",message:`${cu.name} te reconocio: "${kf.reason}" — +${pts} coins`,type:"kudos"});
      await reloadUsers();setKf({toId:"",gold:false,reason:""});toast(`Kudo enviado a ${target.name}! +${pts} coins`);
    }catch(e){toast("Error al enviar kudo");}
  };

  const [nf,setNf]=useState({toId:"all",title:"",body:""});
  const sendNotif=async()=>{if(!nf.title.trim()||!nf.body.trim()){toast("Completa titulo y mensaje");return;}const targets=nf.toId==="all"?allUsers.filter(u=>u.active&&u.role==="user"):allUsers.filter(u=>u.id===nf.toId);try{await Promise.all(targets.map(u=>db.createNotif({recipient_id:u.id,sender_id:cu.id,title:nf.title,message:nf.body,type:"info"})));setNf({toId:"all",title:"",body:""});toast(`Notificacion enviada a ${targets.length} usuario(s)`);}catch(e){toast("Error");}};

  const [pf,setPf]=useState({name:"",pts:100,stock:10,emoji:"🎁",minLevel:1,description:""});
  const [bulletinWeek,setBulletinWeek]=useState("");
  const [bulletinItems,setBulletinItems]=useState(["","","",""]);
  const [allRedemptions,setAllRedemptions]=useState([]);
  const [kudosHistory,setKudosHistory]=useState([]);
  const [userScoreMap,setUserScoreMap]=useState<Record<string,number>>({});
  useEffect(()=>{
    Promise.all([
      sbAll("weekly_metrics?select=game_id,qa_pts,aht_pts,attendance_pts&order=id.asc").catch(()=>[]),
      sbAll("agent_riddle_answers?approved=eq.true&select=game_id&order=id.asc").catch(()=>[]),
      sbAll("agent_task_submissions?approved=eq.true&select=game_id&order=id.asc").catch(()=>[]),
    ]).then(([kpiData,rdlData,tskData])=>{
      const kpiMap:Record<string,number>={};
      (kpiData||[]).forEach((r:any)=>{kpiMap[r.game_id]=(kpiMap[r.game_id]||0)+(r.qa_pts||0)+(r.aht_pts||0)+(r.attendance_pts||0);});
      const rdlMap:Record<string,number>={};
      (rdlData||[]).forEach((r:any)=>{rdlMap[r.game_id]=(rdlMap[r.game_id]||0)+1;});
      const tskMap:Record<string,number>={};
      (tskData||[]).forEach((t:any)=>{tskMap[t.game_id]=(tskMap[t.game_id]||0)+1;});
      const rc=coinSettings?.riddle_coins??2;const tc=coinSettings?.task_coins??2;
      const map:Record<string,number>={};
      allUsers.forEach(u=>{
        // Score = KPI + riddles + tasks (same formula as Leaderboard — no social coins)
        map[u.game_id]=(kpiMap[u.game_id]||0)+(rdlMap[u.game_id]||0)*rc+(tskMap[u.game_id]||0)*tc;
      });
      setUserScoreMap(map);
    }).catch(()=>{});
  },[allUsers.length]);
  useEffect(()=>{
    if(isSA){
      Promise.all([
        sbFetch("kudos_log?select=*&order=created_at.desc&limit=500").catch(()=>[]),
        sbFetch("staff_kudos?status=eq.approved&select=*&order=created_at.desc&limit=500").catch(()=>[]),
      ]).then(([agentKudos, staffKudos])=>{
        // Normalize staff_kudos to same shape as kudos_log
        const normalized=(staffKudos||[]).map(k=>({
          id: k.id,
          from_user_id: k.given_by,
          to_user_id: k.recipient_id,
          reason: k.reason,
          points_given: k.points_awarded,
          created_at: k.created_at,
          _source: "staff", // mark origin
        }));
        // Merge and sort by created_at desc
        const merged=[...(agentKudos||[]),...normalized]
          .sort((a,b)=>new Date(b.created_at||0).getTime()-new Date(a.created_at||0).getTime());
        setKudosHistory(merged);
      });
    }
  },[isSA]);
  const [allStaffRed,setAllStaffRed]=useState([]);
  const [canjeSearch,setCanjeSearch]=useState("");
  // profiles.full_name = game_id para casi todos (el Excel no trae nombres); el nombre real
  // es el que el agente escribió al registrarse en una actividad (el más reciente gana).
  const [regNames,setRegNames]=useState({});
  useEffect(()=>{
    if(tab!=="users"&&tab!=="canjes")return;
    sbAll("activity_registrations?select=game_id,full_name&full_name=not.is.null&order=id.asc").then(d=>{
      const m={};
      (d||[]).forEach(r=>{const k=String(r.game_id||"").toLowerCase();const n=String(r.full_name||"").trim();if(k&&n)m[k]=n;});
      setRegNames(m);
    }).catch(()=>{});
  },[tab]);
  const realName=u=>{
    const gid=String(u?.game_id||"").trim();const n=String(u?.name||"").trim();
    if(n&&n.toLowerCase()!==gid.toLowerCase())return n;
    return regNames[gid.toLowerCase()]||"";
  };
  const canjesFiltered=allRedemptions.filter(r=>{
    if(!canjeSearch.trim())return true;
    const u=allUsers.find(x=>x.id===r.user_id);const pz=prizes.find(p=>p.id===r.reward_id);
    return `${u?.name||""} ${realName(u)} ${u?.project||""} ${u?.game_id||r.game_id||""} ${pz?.name||r.reward_name||""} ${r.status}`.toLowerCase().includes(canjeSearch.toLowerCase());
  });
  // Exporta el historial completo de canjes (quién, qué, cuándo con hora, cuánto, estado) a CSV
  const exportCanjes=()=>{
    const q=v=>`"${String(v??"").replace(/"/g,'""')}"`;
    const lines=[["fecha_hora","agente","game_id","campana","premio","categoria","coins","estado"].join(",")];
    allRedemptions.forEach(r=>{
      const u=allUsers.find(x=>x.id===r.user_id);const pz=prizes.find(p=>p.id===r.reward_id);
      lines.push([q(r.redeemed_at?new Date(r.redeemed_at).toLocaleString("es-MX"):""),q(realName(u)||u?.name||r.user_id),q(u?.game_id||r.game_id||""),q(u?.project||""),q(pz?.name||r.reward_name||""),q(r.category||pz?.min_level||""),q(r.points_spent||r.coins_spent||0),q(r.status)].join(","));
    });
    const blob=new Blob(["\ufeff"+lines.join("\n")],{type:"text/csv;charset=utf-8"});
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`canjes_${new Date().toISOString().slice(0,10)}.csv`;a.click();URL.revokeObjectURL(a.href);
  };
  const [coaches,setCoaches]=useState([]);
  const [groupEditId,setGroupEditId]=useState(null);
  const [groupEdits,setGroupEdits]=useState({});
  useEffect(()=>{if(tab==="grupos")sbFetch("staff_profiles?role=in.(team_coach,quality_coach)&select=game_id,full_name,role&order=role.asc,full_name.asc").then(d=>setCoaches(d||[])).catch(()=>{});},[tab]);
  const reloadCanjes=()=>{
    db.getAllRedemptions().then(d=>setAllRedemptions(d||[])).catch(()=>{});
    sbFetch("staff_redemptions?order=created_at.desc&limit=200").then(d=>setAllStaffRed(d||[])).catch(()=>{});
  };
  useEffect(()=>{if(isSA)reloadCanjes();},[isSA]);
  // Reload canjes every time the admin navigates to that tab
  useEffect(()=>{if(tab==="canjes"||tab==="utilization")reloadCanjes();},[tab]);
  const addPrize=async()=>{if(!pf.name.trim()){toast("Escribe el nombre");return;}try{await db.createPrize({name:pf.name,emoji:pf.emoji||"🎁",points_cost:pf.pts,coins_cost:pf.pts,stock:pf.stock,category:"general",is_active:true,min_level:pf.minLevel,description:pf.description.trim()||null});const updated=await db.getPrizes();setPrizes(updated||[]);
        // Aviso a todos los agentes activos: la carrera por el premio empieza al mismo tiempo para todos
        try{
          const msg=`Categoría ${pf.minLevel} · ${pf.pts} coins · ${pf.stock===-1?"disponible":pf.stock+" pieza"+(pf.stock===1?"":"s")}. ¡Se lo lleva quien lo canjee primero!`;
          const notifs=allUsers.filter(u=>u.active&&u.id).map(u=>({recipient_id:u.id,title:`🎁 Nuevo premio: ${pf.name}`,message:msg,type:"info",is_read:false}));
          for(let i=0;i<notifs.length;i+=100)await sbFetch("notifications",{method:"POST",prefer:"return=minimal",body:JSON.stringify(notifs.slice(i,i+100))});
        }catch(e){console.error("aviso de premio",e);}
        setPf({name:"",pts:100,stock:10,emoji:"🎁",minLevel:1,description:""});toast("Premio añadido y avisado a los agentes");}catch(e){toast("Error al crear premio");}};
  const updPz=async(id,field,val)=>{const dbField=field==="pts"?"points_cost":field==="stock"?"stock":field==="minLevel"?"min_level":field;try{await db.updatePrize(id,{[dbField]:val});const updated=await db.getPrizes();setPrizes(updated||[]);}catch(e){toast("Error");}};

  // Reset de temporada (puntos + coins juntos)
  //
  // El saldo de coins que ve el agente nunca se lee de profiles.coins — se
  // calcula en vivo desde todo el historial (calcScoreCoins: weekly_metrics +
  // riddle/task aprobados + kudos + referidos, menos cada canje no cancelado).
  // Por eso no existe un "reset de coins" independiente: la única forma real
  // de poner el saldo en 0 es borrar estas mismas fuentes. Antes había un
  // segundo botón ("Reiniciar coins trimestral") que solo ponía profiles.coins=0
  // (campo que nadie lee para el saldo real) y borraba los canjes — eso podía
  // dejar al agente con MÁS coins gastables que antes del "reset". Se quitó
  // ese botón para no tener dos acciones distintas que en la práctica hacían
  // lo mismo (una bien, otra mal) — ver el doc de rediseño si en el futuro se
  // quiere un reset de coins de verdad independiente del historial de KPI/nivel.
  const resetAllPoints=async()=>{
    if(!window.confirm("¿INICIAR UN NUEVO TRIMESTRE?\n\nPrimero se guarda una copia del historial de cada agente (coins ganados y gastados, semanas y actividades). Después se borran:\n• Métricas semanales (KPI)\n• Riddles y Tasks aprobadas\n• Kudos, Gold Kudos y Referidos\n• Registros de Actividades aprobados/rechazados y bonus (incluidos los de racha)\n\nSe CONSERVAN: los canjes (como historial, ya no restan coins) y los registros de actividades que siguen pendientes de revisar.\n\nNo se puede deshacer."))return;
    try{
      toast("Guardando el historial del trimestre...");
      const [wm,ra,ts,ar,bn,reds,ss]=await Promise.all([
        sbAll("weekly_metrics?select=*&order=id.asc"),
        sbAll("agent_riddle_answers?approved=eq.true&select=game_id,approved&order=id.asc"),
        sbAll("agent_task_submissions?approved=eq.true&select=game_id,approved&order=id.asc"),
        sbAll("activity_registrations?select=*&order=id.asc"),
        sbAll("coin_bonuses?select=*&order=id.asc"),
        sbAll("reward_redemptions?select=*&order=id.asc"),
        db.getSeasonStart(),
      ]);
      const seasonId=(typeof crypto!=="undefined"&&crypto.randomUUID)?crypto.randomUUID():null;
      if(!seasonId)throw new Error("Este navegador no puede generar el id de la temporada");
      const archive=buildSeasonArchive({users:allUsers,wm,ra,ts,ar,bn,reds,seasonStart:ss,seasonId,coinSettings});
      for(let i=0;i<archive.length;i+=50){
        await sbFetch("season_archive",{method:"POST",prefer:"return=minimal",body:JSON.stringify(archive.slice(i,i+50))});
      }
      // El historial ya está a salvo: ahora sí se borran las fuentes de coins
      const del=(t)=>sbFetch(`${t}?game_id=not.is.null`,{method:"DELETE",prefer:"return=minimal"});
      // Los registros PENDIENTES de actividades se conservan (son personas que ya se anotaron y aún no se revisan);
      // se borran solo los aprobados/rechazados, que son los que daban coins del trimestre anterior.
      await Promise.all([del("weekly_metrics"),del("agent_riddle_answers"),del("agent_task_submissions"),sbFetch("activity_registrations?game_id=not.is.null&status=neq.pending",{method:"DELETE",prefer:"return=minimal"}),del("coin_bonuses")]);
      // referrals:[] closes the "coins de referidos nunca se resetean" gap
      await sbFetch("profiles?is_active=eq.true",{method:"PATCH",body:JSON.stringify({kudos:0,gold_kudos:0,coins:0,referrals:[]}),prefer:"return=minimal"});
      // Marca el inicio de la nueva temporada: los canjes anteriores se conservan pero ya no restan
      await sbFetch("season_log",{method:"POST",prefer:"return=minimal",body:JSON.stringify({id:seasonId,started_by:cu.game_id||cu.username||cu.name||"admin",note:"Inicio de trimestre"})});
      await reloadUsers();toast(`✓ Nuevo trimestre iniciado. Historial guardado de ${archive.length} agentes`);
    }catch(e){toast("No se reinició nada o quedó incompleto: "+(e?.message||"revisa que el SQL de temporadas esté corrido"));console.error(e);}
  };

  const filtered=allUsers.filter(u=>filter==="active"?u.active:!u.active);
  const tabs=[{id:"bulletin",label:"📋 Boletín"},{id:"users",label:"Usuarios"},{id:"kudos",label:"Dar Kudo"},{id:"kudosHistory",label:"👏 Historial Kudos"},{id:"notifSend",label:"Enviar Aviso"},{id:"prizes",label:"Premios"},{id:"coins",label:"🪙 Coins"},{id:"canjes",label:"📦 Canjes"},{id:"referrals",label:"🤝 Referidos"},{id:"grupos",label:"👥 Grupos"},{id:"utilization",label:"📊 Utilización"},{id:"unlocks",label:"🔓 Canjes extra"},{id:"accesos",label:"👣 Accesos"}];

  return(
    <div style={{paddingBottom:100}}>
      {delConfirm&&(<div style={{position:"fixed",inset:0,background:"rgba(10,10,64,0.78)",zIndex:10000,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}><Card style={{width:"100%",maxWidth:340,textAlign:"center"}}><div style={{fontSize:40,marginBottom:8}}>⚠️</div><div style={{color:C.red,fontWeight:800,fontSize:17,marginBottom:8}}>Desactivar usuario</div><div style={{color:C.muted,fontSize:13,marginBottom:16}}>Se desactivara a <strong>{delConfirm.name}</strong>.</div><div style={{display:"flex",gap:8}}><Btn onClick={()=>setDelConfirm(null)} color={C.muted} style={{flex:1,padding:11}}>Cancelar</Btn><Btn onClick={async()=>{await db.updateUser(delConfirm.id,{is_active:false});await reloadUsers();setDelConfirm(null);toast("Usuario desactivado");}} color={C.red} style={{flex:1,padding:11}}>Desactivar</Btn></div></Card></div>)}

      <Card style={{marginBottom:14,background:`linear-gradient(135deg,${C.blue},${C.red})`,border:"none"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <div style={{fontSize:30}}>⚙️</div>
          <div>
            <div style={{color:"#fff",fontWeight:800,fontSize:17}}>PANEL {isSA?"SUPER ADMIN":"ADMIN"}</div>
            <div style={{color:"rgba(255,255,255,0.55)",fontSize:12}}>{cu.name}</div>
          </div>
        </div>
      </Card>

      <div style={{display:"flex",gap:6,marginBottom:14,overflowX:"auto",paddingBottom:2}}>
        {tabs.map(t=><button key={t.id} onClick={()=>setTab(t.id)} style={{padding:"7px 13px",borderRadius:9,border:`1.5px solid ${tab===t.id?C.blue:C.border}`,background:tab===t.id?`${C.blue}12`:"#fff",color:tab===t.id?C.blue:C.muted,fontWeight:700,fontSize:12,cursor:"pointer",whiteSpace:"nowrap",fontFamily:"inherit"}}>{t.label}</button>)}
      </div>

      {tab==="bulletin"&&(
        <div>
          <Card style={{marginBottom:14,background:`${C.blue}08`,border:`1.5px solid ${C.blue}20`}}>
            <div style={{color:C.blue,fontWeight:800,fontSize:15,marginBottom:4}}>📋 Boletín Semanal</div>
            <div style={{color:C.muted,fontSize:12}}>Aparece en el dashboard de todos los agentes</div>
          </Card>
          <Card style={{marginBottom:14}}>
            <div style={{color:C.muted,fontSize:11,letterSpacing:1,marginBottom:12}}>SEMANA</div>
            <input value={bulletinWeek} onChange={e=>setBulletinWeek(e.target.value)} style={{width:"100%",border:`1.5px solid ${C.border}`,borderRadius:8,padding:"9px 11px",fontSize:13,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:C.bg,color:C.text,marginBottom:16}} placeholder="ej. Arpil_12-April_18"/>
            <div style={{color:C.muted,fontSize:11,letterSpacing:1,marginBottom:10}}>ACTIVIDADES (deja vacío para no mostrar)</div>
            {bulletinItems.map((item,i)=>(
              <div key={i} style={{display:"flex",gap:8,marginBottom:8,alignItems:"center"}}>
                <div style={{width:24,height:24,borderRadius:"50%",background:`${C.blue}18`,border:`1px solid ${C.blue}44`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:800,color:C.blue,flexShrink:0}}>{i+1}</div>
                <input value={item} onChange={e=>setBulletinItems(prev=>prev.map((v,j)=>j===i?e.target.value:v))} style={{flex:1,border:`1.5px solid ${C.border}`,borderRadius:8,padding:"8px 11px",fontSize:13,outline:"none",fontFamily:"inherit",background:C.bg,color:C.text}} placeholder={`Actividad ${i+1}...`}/>
              </div>
            ))}
            <div style={{display:"flex",gap:8,marginTop:14}}>
              <Btn onClick={async()=>{
                const acts=bulletinItems.filter(a=>a.trim());
                if(!bulletinWeek.trim()){toast("Escribe la semana");return;}
                try{
                  await sbFetch("weekly_bulletin",{method:"POST",prefer:"return=representation",body:JSON.stringify({week:bulletinWeek.trim(),activities:acts,published_by:cu.game_id||cu.username,updated_at:new Date().toISOString()})});
                  const b=await db.getBulletin();
                  if(b&&b[0])setBulletin(b[0]);
                  toast("Boletín publicado!");
                }catch(e){toast("Error al publicar");}
              }} color={C.blue} style={{flex:1,padding:11}}>📢 PUBLICAR</Btn>
              <Btn onClick={async()=>{
                setBulletinItems(["","","",""]);setBulletinWeek("");
                try{
                  const b=await db.getBulletin();
                  if(b&&b[0]){await sbFetch(`weekly_bulletin?id=eq.${b[0].id}`,{method:"PATCH",body:JSON.stringify({activities:[]}),prefer:"return=representation"});}
                  setBulletin(null);
                  toast("Boletín limpiado");
                }catch(e){toast("Error");}
              }} color={C.red} style={{padding:11}}>🗑️ Limpiar</Btn>
            </div>
          </Card>
        </div>
      )}
      {tab==="users"&&(<div>
        <div style={{marginBottom:12,position:"relative"}}>
          <input id="userSearch" placeholder="🔍 Buscar usuario..." onChange={e=>{
            const q=e.target.value.toLowerCase();
            document.querySelectorAll("[data-user-row]").forEach(el=>{
              el.style.display=el.dataset.userRow.toLowerCase().includes(q)?"":"none";
            });
          }} style={{width:"100%",border:`1.5px solid ${C.border}`,borderRadius:10,padding:"9px 14px",fontSize:13,outline:"none",fontFamily:"inherit",background:C.bg,color:C.text,boxSizing:"border-box"}}/>
        </div>
        {isSA&&(<Card style={{marginBottom:14,border:`1.5px solid ${C.blue}33`}}>
          <div style={{color:C.blue,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:12}}>CREAR NUEVO USUARIO</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
            <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>GAME ID</div><input value={form.gameId||""} onChange={e=>setForm(p=>({...p,gameId:e.target.value}))} style={inp} placeholder="ej. AG-001"/></div>
            <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>NOMBRE</div><input value={form.name} onChange={e=>setForm(p=>({...p,name:e.target.value}))} style={inp} placeholder="Nombre del agente"/></div>
            <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>CONTRASENA</div><input value={form.password} onChange={e=>setForm(p=>({...p,password:e.target.value}))} style={inp} placeholder="Contrasena inicial"/></div>
            <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>PROYECTO</div><input value={form.project} onChange={e=>setForm(p=>({...p,project:e.target.value}))} style={inp}/></div>
            <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>ROL</div><select value={form.role} onChange={e=>setForm(p=>({...p,role:e.target.value}))} style={inp}><option value="user">Usuario</option><option value="admin">Admin</option><option value="superadmin">Super Admin</option></select></div>
          </div>
          <Btn onClick={createUser} disabled={loading} color={C.blue} style={{width:"100%",padding:11}}>{loading?"Creando...":"CREAR USUARIO"}</Btn>
        </Card>)}
        <div style={{display:"flex",gap:0,marginBottom:14,borderRadius:10,overflow:"hidden",border:`1.5px solid ${C.border}`}}>
          {[{k:"active",label:"Activos",count:allUsers.filter(u=>u.active).length,color:C.green,bg:C.greenBg},{k:"inactive",label:"Inactivos",count:allUsers.filter(u=>!u.active).length,color:C.red,bg:C.red2}].map(t=>(
            <button key={t.k} onClick={()=>setFilter(t.k)} style={{flex:1,padding:"10px 8px",background:filter===t.k?t.bg:"#fff",border:"none",borderRight:t.k==="active"?`1px solid ${C.border}`:"none",cursor:"pointer",fontFamily:"inherit"}}>
              <div style={{fontWeight:900,fontSize:20,color:filter===t.k?t.color:C.muted}}>{t.count}</div>
              <div style={{fontSize:11,fontWeight:700,letterSpacing:1,color:filter===t.k?t.color:C.muted}}>{t.label.toUpperCase()}</div>
            </button>
          ))}
        </div>
        {filtered.map(u=>{
          const kudosCoins=(u.kudos||0)+(u.gold_kudos||0)*5;
          const refCoins=((u.referrals||[]).reduce((s,r)=>s+(r.approved?5:1),0));
          return(
          <Card key={u.id} data-user-row={`${u.name} ${realName(u)} ${u.game_id||""} ${u.project||""}`} style={{marginBottom:10,opacity:u.active?1:0.7,border:`1.5px solid ${u.active?C.blue+"33":C.red+"55"}`}}>
            {/* Header row */}
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:10}}>
              <Av av={u.avatar} sz={42} shop={DEFAULT_SHOP}/>
              <div style={{flex:1,minWidth:0}}>
                <div style={{color:C.text,fontWeight:700,fontSize:14}}>{realName(u)||u.name}{u.id===cu.id&&<span style={{color:C.blue,fontSize:10}}> (tu)</span>}</div>
                <div style={{color:C.muted,fontSize:11,marginTop:2,display:"flex",gap:8,flexWrap:"wrap"}}>
                  <span>📋 {u.project||<span style={{fontStyle:"italic"}}>Sin campaña</span>}</span>
                  {u.game_id&&<span>🎮 {u.game_id}</span>}
                </div>
                <div style={{display:"flex",gap:5,flexWrap:"wrap",marginTop:3}}>
                  <Tag color={u.role==="superadmin"?C.red:u.role==="admin"?C.blue:C.muted}>{(u.role||"user").toUpperCase()}</Tag>
                  <Tag color={u.active?C.green:C.red}>{u.active?"ACTIVO":"INACTIVO"}</Tag>
                </div>
              </div>
              {isSA&&u.id!==cu.id&&(
                <div style={{display:"flex",flexDirection:"column",gap:5,flexShrink:0}}>
                  <Btn onClick={()=>toggleActive(u)} color={u.active?C.red:C.green} sm>{u.active?"Desactivar":"Activar"}</Btn>
                  <Btn onClick={()=>{setResetId(resetId===u.id?null:u.id);setNewPw("");setCampaignEditId(null);setPromoteId(null);}} color={resetId===u.id?"#6b7280":C.yellow} sm>{resetId===u.id?"Cancelar":"Contraseña"}</Btn>
                  <Btn onClick={()=>{setCampaignEditId(campaignEditId===u.id?null:u.id);setCampaignEditVal(u.project||"");setResetId(null);setPromoteId(null);}} color={campaignEditId===u.id?"#6b7280":C.blue} sm>{campaignEditId===u.id?"Cerrar":"Campaña"}</Btn>
                  {u.active&&<Btn onClick={()=>{setPromoteId(promoteId===u.id?null:u.id);setResetId(null);setCampaignEditId(null);}} color={promoteId===u.id?"#6b7280":C.purple} sm>{promoteId===u.id?"Cancelar":"⬆️ Promover"}</Btn>}
                  <Btn onClick={()=>setDelConfirm(u)} color={C.red} sm>Desactivar</Btn>
                </div>
              )}
            </div>

            {promoteId===u.id&&(
              <div style={{marginTop:10,padding:"12px 14px",background:`${C.purple}10`,borderRadius:10,border:`1px solid ${C.purple}44`}}>
                <div style={{color:C.purple,fontSize:11,fontWeight:700,marginBottom:8}}>PROMOVER A STAFF — se desactiva su cuenta de agente y se crea la de staff</div>
                <div style={{display:"flex",gap:8,alignItems:"flex-end"}}>
                  <div style={{flex:1}}>
                    <div style={{color:C.muted,fontSize:10,marginBottom:3}}>PUESTO</div>
                    <select value={promoteRole} onChange={e=>setPromoteRole(e.target.value)} style={inp}>
                      {Object.entries(STAFF_ROLES).filter(([k])=>k!=="superadmin").map(([k,v])=><option key={k} value={k}>{v}</option>)}
                    </select>
                  </div>
                  <Btn onClick={()=>promoteToStaff(u)} color={C.purple} sm>Confirmar</Btn>
                </div>
              </div>
            )}

            {/* Stats grid */}
            <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:6,marginBottom:10}}>
              {[
                {icon:"⭐",label:"Score",val:userScoreMap[u.game_id]??"-",color:C.blue,highlight:true},
                {icon:"🪙",label:"Coins",val:u.coins||0,color:C.gold},
                {icon:"👏",label:"Kudos",val:u.kudos||0,color:C.blue},
                {icon:"🌟",label:"Gold K.",val:u.gold_kudos||0,color:"#f59e0b"},
                {icon:"🧩",label:"Riddles",val:u.riddle_completed||0,color:C.purple},
                {icon:"📋",label:"Tasks",val:u.task_completed||0,color:C.red},
                {icon:"🤝",label:"Refs",val:(u.referrals||[]).length,color:C.green},
                {icon:"💎",label:"Ref.Coins",val:refCoins,color:C.green},
              ].map(s=>(
                <div key={s.label} style={{background:s.highlight?`${s.color}18`:`${s.color}0e`,border:`1px solid ${s.highlight?s.color+"55":s.color+"22"}`,borderRadius:8,padding:"6px 8px",textAlign:"center",boxShadow:s.highlight?`0 0 0 1px ${s.color}22`:undefined}}>
                  <div style={{fontSize:14}}>{s.icon}</div>
                  <div style={{color:s.color,fontWeight:900,fontSize:s.highlight?17:15,lineHeight:1.1}}>{s.val}</div>
                  <div style={{color:C.muted,fontSize:9,letterSpacing:0.5,marginTop:2}}>{s.label}</div>
                </div>
              ))}
            </div>

            {isSA&&campaignEditId===u.id&&(
              <div style={{marginTop:12,padding:"12px 14px",background:`${C.blue}08`,borderRadius:10,border:`1.5px solid ${C.blue}30`,display:"flex",gap:8,alignItems:"flex-end"}}>
                <div style={{flex:1}}>
                  <div style={{color:C.blue,fontSize:11,fontWeight:700,marginBottom:4}}>📋 CAMPAÑA / PROYECTO</div>
                  <input type="text" value={campaignEditVal} onChange={e=>setCampaignEditVal(e.target.value)} style={{...inp}} placeholder="ej. Campaign A"/>
                </div>
                <Btn onClick={()=>saveCampaign(u)} color={C.green} sm>Guardar</Btn>
              </div>
            )}
            {isSA&&resetId===u.id&&(
              <div style={{marginTop:12,padding:"12px 14px",background:C.yellowBg,borderRadius:10,border:"1.5px solid #fde68a",display:"flex",gap:8,alignItems:"flex-end"}}>
                <div style={{flex:1}}>
                  <div style={{color:"#92400e",fontSize:11,fontWeight:700,marginBottom:4}}>CONTRASENA TEMPORAL</div>
                  <input type="text" value={newPw} onChange={e=>setNewPw(e.target.value)} style={{...inp,background:"#fffbeb",border:"1.5px solid #fde68a"}}/>
                </div>
                <Btn onClick={()=>savePw(u)} color={C.green} sm>Guardar</Btn>
              </div>
            )}
          </Card>
        );
        })}
      </div>)}

      {tab==="kudos"&&(<Card>
        <div style={{color:C.blue,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:12}}>DAR KUDO A UN AGENTE</div>
        <div style={{marginBottom:10}}><div style={{color:C.muted,fontSize:10,marginBottom:3}}>PARA QUIEN</div><select value={kf.toId} onChange={e=>setKf(p=>({...p,toId:e.target.value}))} style={inp}><option value="">Selecciona un agente</option>{allUsers.filter(u=>u.active&&u.id!==cu.id).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
        <div style={{marginBottom:12}}><div style={{display:"flex",gap:8}}>
          <div onClick={()=>setKf(p=>({...p,gold:false}))} style={{flex:1,padding:10,borderRadius:9,border:`2px solid ${!kf.gold?C.blue:C.border}`,background:!kf.gold?`${C.blue}0e`:C.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:22}}>👏</div><div style={{color:C.text,fontWeight:700,fontSize:12}}>Kudo (+1 coin)</div></div>
          <div onClick={()=>setKf(p=>({...p,gold:true}))} style={{flex:1,padding:10,borderRadius:9,border:`2px solid ${kf.gold?"#f59e0b":C.border}`,background:kf.gold?"#fef9c3":C.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:22}}>🌟</div><div style={{color:C.text,fontWeight:700,fontSize:12}}>Gold Kudo (+5 coins)</div></div>
        </div></div>
        <div style={{marginBottom:14}}><div style={{color:C.muted,fontSize:10,marginBottom:3}}>MOTIVO</div><textarea value={kf.reason} onChange={e=>setKf(p=>({...p,reason:e.target.value}))} rows={3} style={{...inp,resize:"vertical"}} placeholder="Por que merece este reconocimiento?"/></div>
        <Btn onClick={sendKudo} color={C.blue} style={{width:"100%",padding:11}} disabled={!kf.toId||!kf.reason.trim()}>ENVIAR KUDO</Btn>
      </Card>)}

      {tab==="notifSend"&&(<Card>
        <div style={{color:C.blue,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:12}}>ENVIAR NOTIFICACION</div>
        <div style={{marginBottom:10}}><div style={{color:C.muted,fontSize:10,marginBottom:3}}>DESTINATARIO</div><select value={nf.toId} onChange={e=>setNf(p=>({...p,toId:e.target.value}))} style={inp}><option value="all">Todos los usuarios</option>{allUsers.filter(u=>u.active).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
        <div style={{marginBottom:10}}><div style={{color:C.muted,fontSize:10,marginBottom:3}}>TITULO</div><input value={nf.title} onChange={e=>setNf(p=>({...p,title:e.target.value}))} style={inp} placeholder="Titulo de la notificacion"/></div>
        <div style={{marginBottom:14}}><div style={{color:C.muted,fontSize:10,marginBottom:3}}>MENSAJE</div><textarea value={nf.body} onChange={e=>setNf(p=>({...p,body:e.target.value}))} rows={4} style={{...inp,resize:"vertical"}} placeholder="Escribe el mensaje..."/></div>
        <Btn onClick={sendNotif} color={C.blue} style={{width:"100%",padding:11}} disabled={!nf.title.trim()||!nf.body.trim()}>ENVIAR NOTIFICACION</Btn>
      </Card>)}

      {tab==="prizes"&&(<PrizesTab prizes={prizes} setPrizes={setPrizes} pf={pf} setPf={setPf} addPrize={addPrize} updPz={updPz} toast={toast} inp={inp}/>)}

      {tab==="coins"&&(<CoinsTab allUsers={allUsers} coinSettings={coinSettings} onSaveCoinSettings={onSaveCoinSettings} resetAllPoints={resetAllPoints} reloadUsers={reloadUsers} toast={toast} inp={inp}/>)}

      {tab==="kudosHistory"&&(
        <div>
          <Card style={{marginBottom:12,background:`${C.blue}08`,border:`1.5px solid ${C.blue}20`}}>
            <div style={{color:C.blue,fontWeight:800,fontSize:14,marginBottom:2}}>👏 Historial de Kudos</div>
            <div style={{color:C.muted,fontSize:12}}>Todos los kudos enviados a agentes — {kudosHistory.length} total</div>
          </Card>
          {kudosHistory.length===0?<Card style={{textAlign:"center",padding:30,color:C.muted}}>Sin kudos aún.</Card>:kudosHistory.map((k,i)=>{
            const allPeople=[...allUsers,...(allStaff||[]).map(s=>({...s,id:s.id,name:s.name||s.gameId}))];
            const sender=allPeople.find(u=>u.id===k.from_user_id);
            const receiver=allPeople.find(u=>u.id===k.to_user_id);
            const isGold=(k.points_given||0)>=5;
            return(
              <Card key={k.id||i} style={{marginBottom:8}}>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <div style={{fontSize:22,flexShrink:0}}>{isGold?"🌟":"👏"}</div>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{color:C.text,fontWeight:700,fontSize:13}}>
                      {sender?.name||sender?.gameId||k.from_user_id||"Staff"} → {receiver?.name||receiver?.gameId||k.to_user_id}
                    </div>
                    <div style={{color:C.muted,fontSize:10,marginTop:1}}>{k._source==="staff"?"Staff → ":""}{isGold?"Gold Kudo":"Kudo"} · +{k.points_given||1} pts</div>
                    <div style={{color:C.muted,fontSize:11,marginTop:2,fontStyle:"italic"}}>"{k.reason}"</div>
                    <div style={{color:C.muted,fontSize:10,marginTop:2}}>{k.created_at?new Date(k.created_at).toLocaleString("es-MX"):""}</div>
                  </div>
                  <div style={{flexShrink:0}}>
                    <Tag color={isGold?"#f59e0b":C.blue}>{isGold?"Gold +5":"Kudo +1"}</Tag>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {tab==="canjes"&&(
        <div>
          <Card style={{marginBottom:14,background:`${C.blue}08`,border:`1.5px solid ${C.blue}20`}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div style={{color:C.blue,fontWeight:800,fontSize:14,marginBottom:4}}>📦 Historial de Canjes</div>
                <div style={{color:C.muted,fontSize:12}}>Todos los canjes · Cancelar devuelve coins y repone stock</div>
              </div>
              <div style={{display:"flex",gap:6}}>
                <Btn onClick={exportCanjes} color={C.green} sm>⬇️ CSV</Btn>
                <Btn onClick={reloadCanjes} color={C.blue} sm>🔄 Actualizar</Btn>
              </div>
            </div>
            <input value={canjeSearch} onChange={e=>setCanjeSearch(e.target.value)} placeholder="🔍 Buscar por agente, game id, premio o estado..." style={{...inp,marginTop:10}}/>
          </Card>
          {/* Agentes */}
          <div style={{color:C.text,fontWeight:700,fontSize:13,marginBottom:8}}>🏆 Agentes ({canjesFiltered.length}{canjeSearch.trim()?` de ${allRedemptions.length}`:""})</div>
          {canjesFiltered.length===0?<Card style={{marginBottom:14,textAlign:"center",color:C.muted,padding:20}}>Sin canjes de agentes aún.</Card>:canjesFiltered.map((r,i)=>{
            const u=allUsers.find(x=>x.id===r.user_id);
            const prize=prizes.find(p=>p.id===r.reward_id);
            const prizeName=prize?.name||r.reward_name||"Premio eliminado";
            const prizeEmoji=prize?.emoji||"🎁";
            const statusColor={pending:C.yellow,approved:C.green,delivered:C.blue,cancelled:C.red};
            const statusLabel={pending:"Pendiente",approved:"Aprobado",delivered:"Entregado",cancelled:"Cancelado"};
            const borderColor={pending:undefined,approved:`3px solid ${C.green}`,delivered:`3px solid ${C.blue}`,cancelled:`3px solid ${C.red}`};
            const patchStatus=async(newStatus)=>{
              const res=await sbFetch(`reward_redemptions?id=eq.${r.id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({status:newStatus})});
              console.log(`[patchStatus] ${newStatus} →`,res);
              setAllRedemptions(prev=>prev.map(x=>x.id===r.id?{...x,status:newStatus}:x));
            };
            const approveRedemption=async()=>{
              try{
                await patchStatus("approved");
                if(r.user_id){
                  db.createNotif({recipient_id:r.user_id,title:"✅ Premio aprobado",message:`Tu solicitud de "${prizeName}" fue aprobada. ¡Pronto lo recibirás! 🎁`,type:"reward_approved",is_read:false}).catch(()=>{});
                }
                toast(`✅ Canje aprobado para ${u?.name||"agente"}`);
              }catch(e){toast("Error al aprobar: "+(e?.message||"ver consola"));console.error(e);}
            };
            const deliverRedemption=async()=>{
              try{
                await patchStatus("delivered");
                toast(`📦 Marcado como entregado`);
              }catch(e){toast("Error al marcar entregado");console.error(e);}
            };
            const cancelRedemption=async()=>{
              if(!window.confirm(`¿Cancelar este canje y devolver ${r.points_spent||0} 🪙 a ${u?.name||"el agente"}?`))return;
              // Step 1: mark cancelled in DB — continue with refunds even if this fails
              let statusOk=false;
              try{
                // Cambio condicional: solo si en la base el canje sigue pendiente o aprobado.
                // Si otro admin ya lo canceló no se devuelven coins ni stock por segunda vez.
                let moved=null;
                try{moved=await sbFetch(`reward_redemptions?id=eq.${r.id}&status=in.(pending,approved)`,{method:"PATCH",body:JSON.stringify({status:"cancelled"})});}
                catch(err){toast("No se pudo cancelar, no se devolvió nada: "+(err?.message||"error"));console.error("[cancel step1]",err);return;}
                if(!Array.isArray(moved)||moved.length!==1){toast("Este canje ya fue cancelado o cambió de estado. No se devolvió nada.");reloadCanjes();return;}
                setAllRedemptions(prev=>prev.map(x=>x.id===r.id?{...x,status:"cancelled"}:x));
                statusOk=true;
              }
              catch(e){
                console.error("[cancel step1 - continuing with refunds]",e);
                console.info("%c[FIX] Ejecuta esto en Supabase SQL Editor:\nALTER TABLE reward_redemptions DROP CONSTRAINT IF EXISTS reward_redemptions_status_check;\nALTER TABLE reward_redemptions ADD CONSTRAINT reward_redemptions_status_check CHECK (status IN ('pending','approved','delivered','cancelled'));","color:orange;font-weight:bold");
              }
              // Step 2: refund coins
              try{
                if(u?.id){
                  const fresh=await sbFetch(`profiles?id=eq.${u.id}&select=coins`);
                  const cur=fresh?.[0]?.coins||0;
                  await sbFetch(`profiles?id=eq.${u.id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({coins:cur+(r.points_spent||0)})});
                }
              }catch(e){console.error("[cancel step2 coins]",e);}
              // Step 3: restore stock
              try{
                const freshPrize=await sbFetch(`reward_catalog?id=eq.${r.reward_id}&select=id,stock`).catch(()=>[]);
                const currentStock=freshPrize?.[0]?.stock;
                if(currentStock!=null&&currentStock!==-1){
                  await releaseStock(r.reward_id);
                  const updated=await db.getPrizes();setPrizes(updated||[]);
                }
              }catch(e){console.error("[cancel step3 stock]",e);}
              // Step 4: refresh users
              try{await reloadUsers();}catch(e){console.error("[cancel step4]",e);}
              // Step 5: notify agent
              try{
                if(r.user_id){
                  db.createNotif({recipient_id:r.user_id,title:"❌ Canje cancelado",message:`Tu solicitud de "${prizeName}" fue cancelada. Se devolvieron ${r.points_spent||0} 🪙 a tu cuenta.`,type:"reward_cancelled",is_read:false}).catch(()=>{});
                }
              }catch(e){console.error("[cancel step5 notif]",e);}
              if(statusOk){
                toast(`Canje cancelado — ${r.points_spent||0} 🪙 devueltos a ${u?.name||"agente"}`);
              }else{
                toast(`⚠️ Coins y stock restaurados. Actualiza el estado DB manualmente (ver consola).`);
              }
            };
            return(
              <Card key={r.id||i} style={{marginBottom:8,borderLeft:borderColor[r.status]}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8}}>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{color:C.text,fontWeight:700,fontSize:13}}>{realName(u)||u?.name||r.user_id}{(u?.game_id||r.game_id)&&<span style={{color:C.muted,fontWeight:600,fontSize:11}}> · {u?.game_id||r.game_id}</span>}</div>
                    <div style={{color:C.muted,fontSize:11,marginTop:2}}>📋 {u?.project||<span style={{fontStyle:"italic"}}>Sin campaña</span>}</div>
                    <div style={{display:"flex",alignItems:"center",gap:6,marginTop:3}}>
                      <span style={{fontSize:16}}>{prizeEmoji}</span>
                      <span style={{color:C.text,fontSize:13,fontWeight:600}}>{prizeName}</span>
                      <Tag color={C.purple}>Cat. {Math.min(3,r.category||prize?.min_level||1)}</Tag>
                    </div>
                    {r.redeemed_at&&<div style={{color:C.muted,fontSize:11,marginTop:2}}>📅 Solicitado: {new Date(r.redeemed_at).toLocaleString("es-MX",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"})}</div>}
                  </div>
                  <div style={{textAlign:"right",flexShrink:0}}>
                    <div style={{display:"flex",alignItems:"center",gap:4,marginBottom:6,justifyContent:"flex-end"}}>
                      <span>🪙</span>
                      <span style={{color:C.red,fontWeight:800,fontSize:15}}>{r.points_spent||0}</span>
                    </div>
                    <div style={{marginBottom:6}}>
                      <span style={{padding:"2px 8px",borderRadius:6,background:`${statusColor[r.status]||C.muted}18`,color:statusColor[r.status]||C.muted,fontSize:11,fontWeight:700}}>{statusLabel[r.status]||r.status}</span>
                    </div>
                    {r.status==="pending"&&<div style={{display:"flex",flexDirection:"column",gap:5}}>
                      <Btn onClick={approveRedemption} color={C.green} sm>✓ Aprobar</Btn>
                      <Btn onClick={cancelRedemption} color={C.red} sm>✗ Cancelar</Btn>
                    </div>}
                    {r.status==="approved"&&<div style={{display:"flex",flexDirection:"column",gap:5}}>
                      <Btn onClick={deliverRedemption} color={C.blue} sm>📦 Entregado</Btn>
                      <Btn onClick={cancelRedemption} color={C.red} sm>✗ Cancelar</Btn>
                    </div>}
                  </div>
                </div>
              </Card>
            );
          })}
          {/* Staff */}
          <div style={{color:C.text,fontWeight:700,fontSize:13,marginBottom:8,marginTop:16}}>⚡ Staff ({allStaffRed.length})</div>
          {allStaffRed.length===0?<Card style={{textAlign:"center",color:C.muted,padding:20}}>Sin canjes de staff aún.</Card>:allStaffRed.map((r,i)=>{
            const statusColor={pending:C.yellow,approved:C.green,delivered:C.blue,cancelled:C.red};
            const statusLabel={pending:"Pendiente",approved:"Aprobado",delivered:"Entregado",cancelled:"Cancelado"};
            const borderColor={pending:undefined,approved:`3px solid ${C.green}`,delivered:`3px solid ${C.blue}`,cancelled:`3px solid ${C.red}`};
            const prize=prizes.find(p=>p.id===r.reward_id);
            const prizeName=prize?.name||r.reward_name||"Premio";
            const prizeEmoji=prize?.emoji||"🎁";
            const patchStaffStatus=async(newStatus)=>{
              await sbFetch(`staff_redemptions?id=eq.${r.id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({status:newStatus})});
              setAllStaffRed(prev=>prev.map(x=>x.id===r.id?{...x,status:newStatus}:x));
            };
            const approveStaff=async()=>{
              try{await patchStaffStatus("approved");toast("✅ Canje de staff aprobado");}
              catch(e){toast("Error al aprobar");console.error(e);}
            };
            const deliverStaff=async()=>{
              try{await patchStaffStatus("delivered");toast("📦 Marcado como entregado");}
              catch(e){toast("Error");console.error(e);}
            };
            const cancelStaff=async()=>{
              if(!window.confirm(`¿Cancelar este canje de staff?`))return;
              try{
                const movedS=await sbFetch(`staff_redemptions?id=eq.${r.id}&status=in.(pending,approved)`,{method:"PATCH",body:JSON.stringify({status:"cancelled"})});
                if(!Array.isArray(movedS)||movedS.length!==1){toast("Este canje ya fue cancelado o cambió de estado. No se repuso nada.");reloadCanjes();return;}
                setAllStaffRed(prev=>prev.map(x=>x.id===r.id?{...x,status:"cancelled"}:x));
                const freshPrize=await sbFetch(`reward_catalog?id=eq.${r.reward_id}&select=id,stock`).catch(()=>[]);
                const currentStock=freshPrize?.[0]?.stock;
                if(currentStock!=null&&currentStock!==-1){
                  await releaseStock(r.reward_id);
                  const updated=await db.getPrizes();setPrizes(updated||[]);
                }
                toast("Canje cancelado");
              }catch(e){toast("Error al cancelar");console.error(e);}
            };
            return(
              <Card key={r.id||i} style={{marginBottom:8,borderLeft:borderColor[r.status]}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8}}>
                  <div style={{flex:1,minWidth:0}}>
                    {(()=>{const sp=(allStaff||[]).find(s=>(s.gameId||s.game_id)===r.staff_game_id);return<>
                      <div style={{color:C.text,fontWeight:700,fontSize:13}}>{sp?.name&&sp.name!==r.staff_game_id?sp.name:r.staff_game_id}{sp?.name&&sp.name!==r.staff_game_id&&<span style={{color:C.muted,fontWeight:600,fontSize:11}}> · {r.staff_game_id}</span>}</div>
                      <div style={{color:C.muted,fontSize:11,marginTop:2}}>📋 {sp?.project||<span style={{fontStyle:"italic"}}>Sin campaña</span>}</div>
                    </>;})()}
                    <div style={{display:"flex",alignItems:"center",gap:6,marginTop:3}}>
                      <span style={{fontSize:16}}>{prizeEmoji}</span>
                      <span style={{color:C.text,fontSize:13,fontWeight:600}}>{prizeName}</span>
                    </div>
                    {r.redeemed_at&&<div style={{color:C.muted,fontSize:11,marginTop:2}}>📅 Solicitado: {new Date(r.redeemed_at).toLocaleDateString("es-MX",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})}</div>}
                  </div>
                  <div style={{textAlign:"right",flexShrink:0}}>
                    <div style={{display:"flex",alignItems:"center",gap:4,marginBottom:6,justifyContent:"flex-end"}}>
                      <span>🪙</span>
                      <span style={{color:C.red,fontWeight:800,fontSize:15}}>{r.points_spent||0}</span>
                    </div>
                    <div style={{marginBottom:6}}>
                      <span style={{padding:"2px 8px",borderRadius:6,background:`${statusColor[r.status]||C.muted}18`,color:statusColor[r.status]||C.muted,fontSize:11,fontWeight:700}}>{statusLabel[r.status]||r.status}</span>
                    </div>
                    {r.status==="pending"&&<div style={{display:"flex",flexDirection:"column",gap:5}}>
                      <Btn onClick={approveStaff} color={C.green} sm>✓ Aprobar</Btn>
                      <Btn onClick={cancelStaff} color={C.red} sm>✗ Cancelar</Btn>
                    </div>}
                    {r.status==="approved"&&<div style={{display:"flex",flexDirection:"column",gap:5}}>
                      <Btn onClick={deliverStaff} color={C.blue} sm>📦 Entregado</Btn>
                      <Btn onClick={cancelStaff} color={C.red} sm>✗ Cancelar</Btn>
                    </div>}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {tab==="referrals"&&<ReferralsPanel isAdmin={true} currentUser={{game_id:cu.game_id||cu.username||"",username:cu.username||cu.name||""}}/>}
      {tab==="utilization"&&<UtilizationTab allUsers={allUsers} allRedemptions={allRedemptions}/>}
      {tab==="unlocks"&&<UnlocksTab allUsers={allUsers} cu={cu} toast={toast}/>}
      {tab==="accesos"&&<AccessTab allUsers={allUsers}/>}
      {tab==="grupos"&&(
        <div>
          <Card style={{marginBottom:14,background:`${C.blue}08`,border:`1.5px solid ${C.blue}20`}}>
            <div style={{color:C.blue,fontWeight:800,fontSize:14,marginBottom:2}}>👥 Administrar Grupos</div>
            <div style={{color:C.muted,fontSize:12}}>Asigna Team Coach y QA Coach a cada agente</div>
          </Card>
          {allUsers.filter(u=>u.active).map(u=>{
            const isEditing=groupEditId===u.id;
            const e=groupEdits[u.id]||{coach_id:u.coach_id||"",qa_coach:u.qa_coach||"",project:u.project||""};
            const teamCoaches=coaches.filter(c=>c.role==="team_coach");
            const qaCoaches=coaches.filter(c=>c.role==="quality_coach");
            return(
              <Card key={u.id} style={{marginBottom:8}}>
                <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:isEditing?10:0}}>
                  <Av av={u.avatar} sz={36} shop={DEFAULT_SHOP}/>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{color:C.text,fontWeight:700,fontSize:13}}>{u.name}</div>
                    <div style={{color:C.muted,fontSize:11}}>{u.project||"Sin proyecto"} · Coach: {u.coach_id||"—"} · QA: {u.qa_coach||"—"}</div>
                  </div>
                  {isSA&&<Btn onClick={()=>{if(isEditing){setGroupEditId(null);}else{setGroupEdits(p=>({...p,[u.id]:{coach_id:u.coach_id||"",qa_coach:u.qa_coach||"",project:u.project||""}}));setGroupEditId(u.id);}}} color={isEditing?C.muted:C.blue} sm>{isEditing?"Cerrar":"Editar"}</Btn>}
                </div>
                {isEditing&&(
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
                    <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>PROYECTO</div><input value={e.project} onChange={ev=>setGroupEdits(p=>({...p,[u.id]:{...e,project:ev.target.value}}))} style={inp} placeholder="ej. Campaign K"/></div>
                    <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>TEAM COACH</div><select value={e.coach_id} onChange={ev=>setGroupEdits(p=>({...p,[u.id]:{...e,coach_id:ev.target.value}}))} style={inp}><option value="">Sin coach</option>{teamCoaches.map(c=><option key={c.game_id} value={c.game_id}>{c.full_name||c.game_id}</option>)}</select></div>
                    <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>QA COACH</div><select value={e.qa_coach} onChange={ev=>setGroupEdits(p=>({...p,[u.id]:{...e,qa_coach:ev.target.value}}))} style={inp}><option value="">Sin QA coach</option>{qaCoaches.map(c=><option key={c.game_id} value={c.game_id}>{c.full_name||c.game_id}</option>)}</select></div>
                    <div style={{display:"flex",alignItems:"flex-end"}}><Btn onClick={async()=>{try{await db.updateUser(u.id,{team:e.project||null,coach_id:e.coach_id||null,qa_coach:e.qa_coach||null});await reloadUsers();setGroupEditId(null);toast(`${u.name} actualizado`);}catch(ex){toast("Error al guardar");}}} color={C.green} style={{width:"100%",padding:9}}>💾 Guardar</Btn></div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── STAFF COMPONENTS (unchanged) ─────────────────────────────────────────────
function StaffDashboard({user,allStaff,metrics,points,badges,kudos,bulletin}){
  // FIX: read points from staff_points_log (via allStaff.monthPts) — staff_points table is unused/empty
  const meInAllStaff=(allStaff||[]).find(s=>s.id===user.id);
  const totalPts=meInAllStaff?.monthPts||(points?.points_month)||0;
  const totalPtsAll=totalPts; // same source — staff_points_log is cumulative
  const roleEmoji=ROLE_EMOJI[user.role]||"👤";
  const levelNames=["","Rookie","Rising Star","Performer","Elite Coach","Legend"];
  const levelColors=["","#6b7280",S.accent,S.purple,S.yellow,S.green];
  const lv=user.level||1;
  const approvedKudos=(kudos||[]).filter(k=>k.status==="approved");
  return(
    <div style={{paddingBottom:100,background:S.bg,minHeight:"100vh"}}>
      <SCard style={{marginBottom:12,background:`linear-gradient(135deg,${S.accentDk},${S.purple})`,border:"none"}}>
        <div style={{display:"flex",alignItems:"center",gap:14,marginBottom:16}}>
          <div style={{width:68,height:68,borderRadius:"50%",background:`${S.accent}33`,border:`2px solid ${S.accent}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:32,flexShrink:0}}>{roleEmoji}</div>
          <div style={{flex:1}}>
            <div style={{fontSize:18,fontWeight:900,color:S.text}}>{user.name}</div>
            <div style={{color:"#a5b4fc",fontSize:13,marginTop:2}}>{STAFF_ROLES[user.role]}</div>
            <div style={{display:"flex",alignItems:"center",gap:6,marginTop:6}}>
              <div style={{padding:"3px 10px",borderRadius:20,background:`${levelColors[lv]}22`,border:`1px solid ${levelColors[lv]}`,color:levelColors[lv],fontWeight:700,fontSize:11}}>LVL {lv} · {levelNames[lv]||"Rookie"}</div>
              {user.project&&<div style={{color:"rgba(255,255,255,0.5)",fontSize:11}}>{user.project}</div>}
            </div>
          </div>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:10}}>
          {[{label:"Month Pts",val:totalPts,color:S.yellow},{label:"Total Pts",val:totalPtsAll,color:S.green},{label:"Badges",val:(badges||[]).length,color:S.purple}].map(stat=>(
            <div key={stat.label} style={{background:"rgba(255,255,255,0.1)",borderRadius:10,padding:"10px 8px",textAlign:"center"}}>
              <div style={{color:stat.color,fontWeight:900,fontSize:20}}>{stat.val}</div>
              <div style={{color:"rgba(255,255,255,0.5)",fontSize:10,marginTop:2}}>{stat.label}</div>
            </div>
          ))}
        </div>
      </SCard>
      <BulletinCard bulletin={bulletin}/>
      <SCard style={{marginBottom:12}}>
        <div style={{color:S.muted,fontSize:11,letterSpacing:2,marginBottom:12}}>RECENT WEEKLY PERFORMANCE</div>
        {(metrics||[]).length===0?(<div style={{textAlign:"center",color:S.muted,fontSize:13,padding:20}}>No metrics uploaded yet.</div>):(<div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:8}}>{(metrics||[]).slice(0,4).map((w,i)=>{const pts=w.pts_week_total||0;const pct=Math.min((pts/20)*100,100);return(<div key={i} style={{background:pct>=80?`${S.green}22`:pct>=50?`${S.yellow}22`:`${S.red}22`,border:`1px solid ${pct>=80?S.green:pct>=50?S.yellow:S.red}44`,borderRadius:10,padding:"9px 5px",textAlign:"center"}}><div style={{color:S.muted,fontSize:9}}>W{i+1}</div><div style={{color:S.text,fontWeight:900,fontSize:18}}>{pts}</div><div style={{color:S.muted,fontSize:9}}>pts</div></div>);})}</div>)}
      </SCard>
      {approvedKudos.length>0&&(<SCard style={{marginBottom:12}}><div style={{color:S.muted,fontSize:11,letterSpacing:2,marginBottom:12}}>RECENT KUDOS</div>{approvedKudos.slice(0,3).map((k,i)=>(<div key={i} style={{display:"flex",gap:10,alignItems:"flex-start",marginBottom:10,paddingBottom:10,borderBottom:i<2?`1px solid ${S.border}`:"none"}}><div style={{fontSize:22}}>{k.kudo_type==="gold"?"🌟":"👏"}</div><div style={{flex:1}}><div style={{color:k.kudo_type==="gold"?S.yellow:S.accent,fontWeight:700,fontSize:13}}>{k.kudo_type==="gold"?"Gold Kudo":"Kudo"} · +{k.points_awarded} pts</div><div style={{color:S.muted,fontSize:12,fontStyle:"italic",marginTop:2}}>"{k.reason}"</div></div></div>))}</SCard>)}
      {(badges||[]).length>0&&(<SCard><div style={{color:S.muted,fontSize:11,letterSpacing:2,marginBottom:12}}>MY BADGES</div><div style={{display:"flex",flexWrap:"wrap",gap:8}}>{(badges||[]).map((b,i)=>(<div key={i} style={{padding:"6px 12px",borderRadius:20,background:`${S.accent}22`,border:`1px solid ${S.accent}44`,color:S.accent,fontSize:12,fontWeight:700}}>{b.badge_emoji||"🏅"} {b.badge_name}</div>))}</div></SCard>)}
    </div>
  );
}


function StaffNotifs({user, notifs, allStaff, onRefresh}){
  const [verified,setVerified]=useState({});
  const mine=(notifs||[]).filter(n=>n.recipient_id===user.id).sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0));
  const unread=mine.filter(n=>!n.is_read).length;

  const markRead=async(id)=>{
    try{await sbFetch(`notifications?id=eq.${id}`,{method:"PATCH",body:JSON.stringify({is_read:true})});}catch(e){}
    if(onRefresh)onRefresh();
  };

  const verifySession=async(n)=>{
    try{
      // Pull all agent_responded sessions for this manager, then pick the best match
      const sessions=await sbFetch(`coaching_sessions?status=eq.agent_responded&manager_game_id=eq.${encodeURIComponent(user.gameId)}&order=created_at.desc&limit=20`).catch(()=>[]);
      if(sessions&&sessions.length>0){
        // Try to match session by agent/coach IDs mentioned in the notification message
        const msg=n.message||"";
        let session=sessions.find(s=>msg.includes(s.agent_game_id)&&msg.includes(s.coach_game_id))||sessions[0];
        await sbFetch(`coaching_sessions?id=eq.${session.id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({
          manager_confirmed:true,
          manager_responded_at:new Date().toISOString(),
          status:"completed",
        })});
        // Award points to coach (duplicate-safe via reference_id)
        const coachStaff=await sbFetch(`staff_profiles?game_id=eq.${encodeURIComponent(session.coach_game_id)}&select=id,coins`).catch(()=>[]);
        if(coachStaff?.[0]){
          const existing=await sbFetch(`staff_points_log?reference_id=eq.${session.id}&source=eq.coaching_session`).catch(()=>[]);
          if(!existing?.length){
            await sbFetch("staff_points_log",{method:"POST",prefer:"return=minimal",body:JSON.stringify({
              staff_game_id:session.coach_game_id,points:10,source:"coaching_session",
              week:session.week||"",description:`Coaching session completada con ${session.agent_game_id}`,
              status:"approved",reference_id:session.id,created_at:new Date().toISOString(),
            })});
          }
          const logRes=await sbFetch(`staff_points_log?staff_game_id=eq.${encodeURIComponent(session.coach_game_id)}&status=eq.approved&select=points`).catch(()=>[]);
          const total=(logRes||[]).reduce((s,r)=>s+(r.points||0),0);
          await sbFetch(`staff_profiles?id=eq.${coachStaff[0].id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({coins:total})});
          await sbFetch("notifications",{method:"POST",prefer:"return=minimal",body:JSON.stringify({
            recipient_id:coachStaff[0].id,
            title:"⭐ Coaching Session verificada",
            message:`Tu sesión con ${session.agent_game_id} fue verificada. +10 puntos acreditados.`,
            type:"coaching_complete",emoji:"⭐",is_read:false,
          })});
        }
        // Also notify the agent that the session was completed
        const agentProfile=await sbFetch(`profiles?game_id=eq.${encodeURIComponent(session.agent_game_id)}&select=id`).catch(()=>[]);
        if(agentProfile?.[0]?.id){
          await sbFetch("notifications",{method:"POST",prefer:"return=minimal",body:JSON.stringify({
            recipient_id:agentProfile[0].id,
            title:"✅ Sesión de Coaching completada",
            message:`Tu coaching session con ${session.coach_game_id} fue verificada y completada. ¡Buen trabajo! 🎉`,
            type:"coaching_complete",is_read:false,
          })});
        }
      }
      await markRead(n.id);
      setVerified(p=>({...p,[n.id]:true}));
    }catch(e){alert("Error al verificar sesión");}
  };

  return(
    <div style={{paddingBottom:100,background:S.bg,minHeight:"100vh"}}>
      <SCard style={{marginBottom:14,background:`linear-gradient(135deg,${S.accentDk},${S.purple})`,border:"none"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div>
            <div style={{fontSize:28}}>🔔</div>
            <div style={{color:S.text,fontWeight:800,fontSize:17}}>Avisos</div>
            <div style={{color:S.muted,fontSize:12}}>{unread} sin leer</div>
          </div>
          {unread>0&&<SBtn onClick={async()=>{for(const n of mine.filter(x=>!x.is_read))await markRead(n.id);}} color={S.accent} sm>Todas leídas</SBtn>}
        </div>
      </SCard>
      {mine.length===0&&<SCard style={{textAlign:"center",padding:40}}><div style={{fontSize:48,marginBottom:8}}>📭</div><div style={{color:S.muted}}>Sin notificaciones.</div></SCard>}
      {mine.map(n=>{
        const isRead=n.is_read;
        const isVerify=n.type==="coaching_verify"&&!verified[n.id];
        return(
          <SCard key={n.id} style={{marginBottom:10,border:`1.5px solid ${isRead&&!isVerify?S.border:S.accent}`,background:isRead&&!isVerify?S.bgCard:`${S.accent}08`}}>
            <div style={{display:"flex",gap:10,alignItems:"flex-start"}} onClick={()=>{if(!isVerify)markRead(n.id);}}>
              <div style={{fontSize:26,flexShrink:0}}>{n.emoji||"📢"}</div>
              <div style={{flex:1}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:4}}>
                  <div style={{color:S.text,fontWeight:700,fontSize:14}}>{n.title}</div>
                  {!isRead&&<div style={{width:8,height:8,borderRadius:"50%",background:S.accent,flexShrink:0,marginTop:4}}/>}
                </div>
                <div style={{color:S.muted,fontSize:12,lineHeight:1.5}}>{n.message}</div>
              </div>
            </div>
            {isVerify&&(
              <div style={{marginTop:10,display:"flex",gap:8}}>
                <SBtn onClick={()=>verifySession(n)} color={S.green} style={{flex:1}}>✓ Verificar y dar +10 pts</SBtn>
                <SBtn onClick={()=>markRead(n.id)} color={S.red} style={{flex:1}} sm>✗ Rechazar</SBtn>
              </div>
            )}
            {verified[n.id]&&<div style={{marginTop:8,color:S.green,fontSize:12,fontWeight:700}}>✅ Verificado — puntos acreditados al coach</div>}
          </SCard>
        );
      })}
    </div>
  );
}

function StaffLeaderboard({user,allStaff}){const peers=allStaff.filter(u=>u.active);const sorted=[...peers].sort((a,b)=>(b.monthPts||0)-(a.monthPts||0));const medals=["🥇","🥈","🥉"];return(<div style={{paddingBottom:100,background:S.bg,minHeight:"100vh"}}><SCard style={{marginBottom:14,background:`linear-gradient(135deg,${S.accentDk},${S.purple})`,border:"none",textAlign:"center"}}><div style={{fontSize:34}}>🏆</div><div style={{color:S.text,fontWeight:800,fontSize:20}}>LEADERBOARD</div><div style={{color:S.muted,fontSize:12}}>{STAFF_ROLES[user.role]} · {user.project}</div></SCard>{sorted.length===0&&<SCard style={{textAlign:"center",padding:40}}><div style={{fontSize:48,marginBottom:8}}>👥</div><div style={{color:S.muted}}>No peers found.</div></SCard>}{sorted.map((u,i)=>{const isMe=u.id===user.id;const pts=u.monthPts||0;return(<div key={u.id} style={{display:"flex",alignItems:"center",gap:12,padding:"12px 14px",marginBottom:8,borderRadius:14,background:isMe?`${S.accent}18`:S.bgCard,border:`1px solid ${isMe?S.accent:S.border}`}}><div style={{width:30,textAlign:"center",fontWeight:900,color:i<3?"#f59e0b":S.muted,fontSize:i<3?20:14}}>{i<3?medals[i]:`#${i+1}`}</div><div style={{width:44,height:44,borderRadius:"50%",background:`${S.accent}22`,border:`1px solid ${S.accent}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:22,flexShrink:0}}>{ROLE_EMOJI[u.role]||"👤"}</div><div style={{flex:1}}><div style={{color:S.text,fontWeight:700,fontSize:14}}>{u.name}{isMe&&<span style={{color:S.accent,fontSize:11}}> · YOU</span>}</div><div style={{color:S.muted,fontSize:11}}>{u.project}</div></div><div style={{textAlign:"right"}}><div style={{color:S.accent,fontWeight:900,fontSize:19}}>{pts}</div><div style={{color:S.muted,fontSize:11}}>pts</div></div></div>);})}</div>);}

function StaffInnovation({user,innovations,onSubmit,onApprove,isSuperAdmin}){const [tab,setTab]=useState("my");const [form,setForm]=useState({category:"process_improvement",title:"",description:"",tool_used:""});const [submitting,setSubmitting]=useState(false);const myInnovations=(innovations||[]).filter(i=>i.staff_id===user.id);const pending=(innovations||[]).filter(i=>i.status==="pending");const reviewed=(innovations||[]).filter(i=>i.status!=="pending");const isManager=user.role==="manager"||user.role==="training_manager"||isSuperAdmin;const inp={width:"100%",border:`1px solid ${S.border}`,borderRadius:8,padding:"9px 11px",fontSize:13,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:S.bg,color:S.text};const submit=async()=>{if(!form.title.trim()||!form.description.trim())return;setSubmitting(true);const cat=INNOVATION_CATS[form.category];await onSubmit({...form,staff_id:user.id,status:"pending",points_awarded:cat.pts,week_reference:new Date().toISOString().split("T")[0]});setForm({category:"process_improvement",title:"",description:"",tool_used:""});setSubmitting(false);};const tabs=[{id:"my",label:"My Submissions",show:true},{id:"submit",label:"+ Submit",show:true},{id:"pending",label:`Pending (${pending.length})`,show:isManager},{id:"history",label:`📜 History (${reviewed.length})`,show:isManager}];return(<div style={{paddingBottom:100,background:S.bg,minHeight:"100vh"}}><SCard style={{marginBottom:14,background:`linear-gradient(135deg,${S.accentDk},${S.purple})`,border:"none"}}><div style={{fontSize:32}}>🚀</div><div style={{color:S.text,fontWeight:800,fontSize:18}}>Innovation & AI Projects</div><div style={{color:S.muted,fontSize:12,marginTop:4}}>Submit projects to earn bonus points</div></SCard><div style={{display:"flex",gap:6,marginBottom:14,overflowX:"auto"}}>{tabs.filter(t=>t.show).map(t=><button key={t.id} onClick={()=>setTab(t.id)} style={{padding:"7px 14px",borderRadius:9,border:`1px solid ${tab===t.id?S.accent:S.border}`,background:tab===t.id?`${S.accent}22`:S.bgCard,color:tab===t.id?S.accent:S.muted,fontWeight:700,fontSize:12,cursor:"pointer",whiteSpace:"nowrap",fontFamily:"inherit"}}>{t.label}</button>)}</div>{tab==="my"&&(<div>{myInnovations.length===0&&<SCard style={{textAlign:"center",padding:32}}><div style={{fontSize:40,marginBottom:8}}>💡</div><div style={{color:S.muted}}>No submissions yet.</div></SCard>}{myInnovations.map((inn,i)=>{const cat=INNOVATION_CATS[inn.category]||{};return(<SCard key={i} style={{marginBottom:10}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8}}><div style={{display:"flex",gap:8,alignItems:"center"}}><div style={{fontSize:22}}>{cat.emoji||"💡"}</div><div><div style={{color:S.text,fontWeight:700}}>{inn.title}</div><div style={{color:S.muted,fontSize:11}}>{cat.label}</div></div></div><div style={{padding:"3px 10px",borderRadius:20,background:inn.status==="approved"?`${S.green}22`:inn.status==="rejected"?`${S.red}22`:`${S.yellow}22`,color:inn.status==="approved"?S.green:inn.status==="rejected"?S.red:S.yellow,fontSize:11,fontWeight:700}}>{inn.status.toUpperCase()}</div></div>{inn.status==="approved"&&<div style={{color:S.green,fontWeight:700,fontSize:13}}>+{inn.points_awarded} pts earned</div>}</SCard>);})}</div>)}{tab==="submit"&&(<SCard><div style={{color:S.muted,fontSize:11,letterSpacing:2,marginBottom:14}}>NEW SUBMISSION</div><div style={{marginBottom:12}}><div style={{color:S.muted,fontSize:11,marginBottom:5}}>CATEGORY</div><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>{Object.entries(INNOVATION_CATS).filter(([k,v])=>!v.adminOnly||isSuperAdmin).map(([k,v])=>(<div key={k} onClick={()=>setForm(p=>({...p,category:k}))} style={{padding:10,borderRadius:9,border:`1.5px solid ${form.category===k?S.accent:S.border}`,background:form.category===k?`${S.accent}18`:S.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:20}}>{v.emoji}</div><div style={{color:S.text,fontSize:11,fontWeight:700,marginTop:3}}>{v.label}</div><div style={{color:S.accent,fontSize:10}}>+{v.pts} pts</div></div>))}</div></div><div style={{marginBottom:10}}><div style={{color:S.muted,fontSize:11,marginBottom:4}}>TITLE</div><input value={form.title} onChange={e=>setForm(p=>({...p,title:e.target.value}))} style={inp} placeholder="Project name"/></div><div style={{marginBottom:10}}><div style={{color:S.muted,fontSize:11,marginBottom:4}}>DESCRIPTION</div><textarea value={form.description} onChange={e=>setForm(p=>({...p,description:e.target.value}))} rows={4} style={{...inp,resize:"vertical"}} placeholder="Describe what you did..."/></div>{(form.category==="ai_project"||form.category==="process_improvement")&&(<div style={{marginBottom:14}}><div style={{color:S.muted,fontSize:11,marginBottom:4}}>TOOL USED</div><input value={form.tool_used} onChange={e=>setForm(p=>({...p,tool_used:e.target.value}))} style={inp} placeholder="e.g. ChatGPT, Claude..."/></div>)}<SBtn onClick={submit} disabled={submitting||!form.title.trim()||!form.description.trim()} style={{width:"100%",padding:11}}>{submitting?"Submitting...":"SUBMIT"}</SBtn></SCard>)}{tab==="pending"&&isManager&&(<div>{pending.length===0&&<SCard style={{textAlign:"center",padding:32}}><div style={{fontSize:40,marginBottom:8}}>✅</div><div style={{color:S.muted}}>No pending.</div></SCard>}{pending.map((inn,i)=>{const cat=INNOVATION_CATS[inn.category]||{};const canApprove=inn.category==="ai_project"?isSuperAdmin:true;return(<SCard key={i} style={{marginBottom:12}}><div style={{display:"flex",gap:8,alignItems:"center",marginBottom:8}}><div style={{fontSize:22}}>{cat.emoji||"💡"}</div><div><div style={{color:S.text,fontWeight:700}}>{inn.title}</div><div style={{color:S.muted,fontSize:11}}>{cat.label} · +{inn.points_awarded} pts</div></div></div><div style={{color:S.muted,fontSize:12,marginBottom:8}}>{inn.description}</div>{!canApprove&&<div style={{color:S.yellow,fontSize:12,padding:"8px 12px",background:`${S.yellow}18`,borderRadius:8,marginBottom:8}}>⚠️ Only Super Admin can approve AI Projects</div>}{canApprove&&(<div style={{display:"flex",gap:8}}><SBtn onClick={()=>onApprove(inn.id,true,"")} color={S.green} style={{flex:1}}>✓ Approve</SBtn><SBtn onClick={()=>onApprove(inn.id,false,"Not meeting criteria")} color={S.red} style={{flex:1}}>✗ Reject</SBtn></div>)}</SCard>);})}</div>)}{tab==="history"&&isManager&&(<div><div style={{color:S.muted,fontSize:11,fontWeight:700,letterSpacing:1,marginBottom:10}}>HISTORIAL DE PROYECTOS</div>{reviewed.length===0&&<SCard style={{textAlign:"center",padding:32}}><div style={{fontSize:40,marginBottom:8}}>📜</div><div style={{color:S.muted}}>No hay proyectos revisados aún.</div></SCard>}{[...reviewed].sort((a,b)=>new Date(b.reviewed_at||b.created_at).getTime()-new Date(a.reviewed_at||a.created_at).getTime()).map((inn,i)=>{const cat=INNOVATION_CATS[inn.category]||{};return(<SCard key={i} style={{marginBottom:10,borderLeft:`3px solid ${inn.status==="approved"?S.green:S.red}`}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:6}}><div style={{display:"flex",gap:8,alignItems:"center"}}><div style={{fontSize:20}}>{cat.emoji||"💡"}</div><div><div style={{color:S.text,fontWeight:700,fontSize:13}}>{inn.title}</div><div style={{color:S.muted,fontSize:11}}>{cat.label}</div></div></div><div style={{padding:"3px 10px",borderRadius:20,background:inn.status==="approved"?`${S.green}22`:`${S.red}22`,color:inn.status==="approved"?S.green:S.red,fontSize:11,fontWeight:700}}>{inn.status==="approved"?"✅ APROBADO":"❌ RECHAZADO"}</div></div>{inn.description&&<div style={{color:S.muted,fontSize:12,marginBottom:6,lineHeight:1.5}}>{inn.description.substring(0,120)}{inn.description.length>120?"...":""}</div>}{inn.review_notes&&<div style={{color:S.muted,fontSize:11,fontStyle:"italic",padding:"6px 10px",background:`${S.border}44`,borderRadius:6,marginBottom:6}}>📝 {inn.review_notes}</div>}<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:4}}><div style={{color:S.muted,fontSize:10}}>{inn.reviewed_at?new Date(inn.reviewed_at).toLocaleDateString("es-MX"):new Date(inn.created_at).toLocaleDateString("es-MX")}</div>{inn.status==="approved"&&<div style={{color:S.green,fontWeight:800,fontSize:13}}>+{inn.points_awarded} pts</div>}</div></SCard>);})}</div>)}</div>);}

function StaffKudos({user,allStaff,kudos,onSendKudo,onApproveKudo,isManager,allAgents}){const [tab,setTab]=useState("received");const [sendTab,setSendTab]=useState("staff");const [form,setForm]=useState({toId:"",type:"regular",reason:""});const [sending,setSending]=useState(false);const received=(kudos||[]).filter(k=>k.status==="approved");const pending=(kudos||[]).filter(k=>k.status==="pending");const peers=allStaff.filter(u=>u.active&&u.id!==user.id);const inp={width:"100%",border:`1px solid ${S.border}`,borderRadius:8,padding:"9px 11px",fontSize:13,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:S.bg,color:S.text};const send=async()=>{if(!form.toId||!form.reason.trim())return;setSending(true);await onSendKudo({recipient_id:form.toId,given_by:user.id,kudo_type:form.type,reason:form.reason,points_awarded:form.type==="gold"?5:1,status:"pending"});setForm({toId:"",type:"regular",reason:""});setSending(false);};const tabs=[{id:"received",label:"Received",show:true},{id:"send",label:"Send Kudo",show:true},{id:"pending",label:`Pending (${pending.length})`,show:isManager}];return(<div style={{paddingBottom:100,background:S.bg,minHeight:"100vh"}}><SCard style={{marginBottom:14,background:`linear-gradient(135deg,${S.accentDk},${S.purple})`,border:"none"}}><div style={{fontSize:32}}>👏</div><div style={{color:S.text,fontWeight:800,fontSize:18}}>Kudos</div><div style={{display:"flex",gap:16,marginTop:10}}><div style={{textAlign:"center"}}><div style={{color:S.yellow,fontWeight:900,fontSize:20}}>{received.filter(k=>k.kudo_type==="gold").length}</div><div style={{color:S.muted,fontSize:10}}>GOLD</div></div><div style={{textAlign:"center"}}><div style={{color:S.accent,fontWeight:900,fontSize:20}}>{received.filter(k=>k.kudo_type==="regular").length}</div><div style={{color:S.muted,fontSize:10}}>REGULAR</div></div></div></SCard><div style={{display:"flex",gap:6,marginBottom:14,overflowX:"auto"}}>{tabs.filter(t=>t.show).map(t=><button key={t.id} onClick={()=>setTab(t.id)} style={{padding:"7px 14px",borderRadius:9,border:`1px solid ${tab===t.id?S.accent:S.border}`,background:tab===t.id?`${S.accent}22`:S.bgCard,color:tab===t.id?S.accent:S.muted,fontWeight:700,fontSize:12,cursor:"pointer",whiteSpace:"nowrap",fontFamily:"inherit"}}>{t.label}</button>)}</div>{tab==="received"&&(<div>{received.length===0&&<SCard style={{textAlign:"center",padding:32}}><div style={{fontSize:40,marginBottom:8}}>👏</div><div style={{color:S.muted}}>No kudos yet.</div></SCard>}{received.map((k,i)=>(<SCard key={i} style={{marginBottom:10}}><div style={{display:"flex",gap:10,alignItems:"center"}}><div style={{fontSize:28}}>{k.kudo_type==="gold"?"🌟":"👏"}</div><div style={{flex:1}}><div style={{color:k.kudo_type==="gold"?S.yellow:S.accent,fontWeight:700}}>{k.kudo_type==="gold"?"Gold Kudo":"Kudo"} · +{k.points_awarded} pts</div><div style={{color:S.muted,fontSize:12,fontStyle:"italic",marginTop:2}}>"{k.reason}"</div></div></div></SCard>))}</div>)}{tab==="send"&&(<SCard>
        <div style={{color:S.muted,fontSize:11,letterSpacing:2,marginBottom:10}}>SEND A KUDO</div>
        <div style={{display:"flex",gap:6,marginBottom:12}}>
          {[{id:"staff",label:"⚡ Staff"},{id:"agents",label:"🏆 Agents"}].map(t=>(
            <button key={t.id} onClick={()=>{setSendTab(t.id);setForm(p=>({...p,toId:""}));}} style={{padding:"6px 14px",borderRadius:8,border:`1px solid ${sendTab===t.id?S.accent:S.border}`,background:sendTab===t.id?`${S.accent}22`:S.bg,color:sendTab===t.id?"#a5b4fc":S.muted,fontWeight:700,fontSize:11,cursor:"pointer",fontFamily:"inherit"}}>{t.label}</button>
          ))}
        </div>
        <div style={{marginBottom:12}}><div style={{color:S.muted,fontSize:11,marginBottom:4}}>TO</div>
        <select value={form.toId} onChange={e=>setForm(p=>({...p,toId:e.target.value}))} style={inp}>
          <option value="">Select...</option>
          {sendTab==="staff"?peers.map(u=><option key={u.id} value={u.id}>{u.gameId||u.name} · {STAFF_ROLES[u.role]}</option>):(allAgents||[]).filter(u=>u.active&&u.role==="user").map(u=><option key={u.id} value={u.id}>{u.name} · {u.project}</option>)}
        </select></div><div style={{marginBottom:12}}><div style={{display:"flex",gap:8}}><div onClick={()=>setForm(p=>({...p,type:"regular"}))} style={{flex:1,padding:10,borderRadius:9,border:`1.5px solid ${form.type==="regular"?S.accent:S.border}`,background:form.type==="regular"?`${S.accent}18`:S.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:22}}>👏</div><div style={{color:S.text,fontWeight:700,fontSize:12}}>Kudo (+1pt)</div></div><div onClick={()=>setForm(p=>({...p,type:"gold"}))} style={{flex:1,padding:10,borderRadius:9,border:`1.5px solid ${form.type==="gold"?S.yellow:S.border}`,background:form.type==="gold"?`${S.yellow}18`:S.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:22}}>🌟</div><div style={{color:S.text,fontWeight:700,fontSize:12}}>Gold (+5pts)</div></div></div></div><div style={{marginBottom:14}}><div style={{color:S.muted,fontSize:11,marginBottom:4}}>REASON</div><textarea value={form.reason} onChange={e=>setForm(p=>({...p,reason:e.target.value}))} rows={3} style={{...inp,resize:"vertical"}} placeholder="Why do they deserve this?"/></div><SBtn onClick={async()=>{
          if(sendTab==="agents"){
            if(!form.toId||!form.reason.trim())return;
            const target=(allAgents||[]).find(u=>u.id===form.toId);
            if(!target)return;
            try{
              const pts=form.type==="gold"?5:1;
              await sbFetch("kudos_log",{method:"POST",prefer:"return=representation",body:JSON.stringify({from_user_id:user.id,to_user_id:target.id,reason:form.reason,category:"general",points_given:pts})});
              await sbFetch(`profiles?id=eq.${target.id}`,{method:"PATCH",prefer:"return=representation",body:JSON.stringify({kudos:(target.kudos||0)+(form.type==="gold"?0:1),gold_kudos:(target.gold_kudos||0)+(form.type==="gold"?1:0)})});
              setForm({toId:"",type:"regular",reason:""});
            }catch(e){}
          } else { send(); }
        }} disabled={sending||!form.toId||!form.reason.trim()} style={{width:"100%",padding:11}}>{sending?"Sending...":"SEND KUDO"}</SBtn></SCard>)}{tab==="pending"&&isManager&&(<div>{pending.length===0&&<SCard style={{textAlign:"center",padding:32}}><div style={{fontSize:40,marginBottom:8}}>✅</div><div style={{color:S.muted}}>No pending.</div></SCard>}{pending.map((k,i)=>{const sender=[...allStaff,...(allAgents||[])].find(u=>u.id===k.given_by);const recipient=[...allStaff,...(allAgents||[])].find(u=>u.id===k.recipient_id);const senderName=sender?.name||sender?.gameId||k.given_by||"Unknown";const recipientName=recipient?.name||recipient?.gameId||k.recipient_id||"Unknown";return(<SCard key={i} style={{marginBottom:10}}><div style={{display:"flex",gap:8,alignItems:"center",marginBottom:6}}><div style={{fontSize:24}}>{k.kudo_type==="gold"?"🌟":"👏"}</div><div style={{flex:1}}><div style={{color:S.text,fontWeight:700}}>{k.kudo_type==="gold"?"Gold Kudo":"Kudo"} · +{k.points_awarded} pts</div><div style={{color:S.accent,fontSize:12,marginTop:2}}>{senderName} <span style={{color:S.muted}}>→</span> {recipientName}</div></div></div><div style={{color:S.muted,fontSize:12,marginBottom:12,fontStyle:"italic"}}>"{k.reason}"</div><div style={{display:"flex",gap:8}}><SBtn onClick={()=>onApproveKudo(k.id,true)} color={S.green} style={{flex:1}} sm>✓ Approve</SBtn><SBtn onClick={()=>onApproveKudo(k.id,false)} color={S.red} style={{flex:1}} sm>✗ Reject</SBtn></div></SCard>);})}</div>)}</div>);}

function StaffProfile({user,onUpdate,toast}){const [av,setAv]=useState(user.avatar||{base:"b1",hair:null,accessory:null,outfit:null,background:null});const [saving,setSaving]=useState(false);const saveAv=async()=>{setSaving(true);try{await staffDb.update(user.id,{avatar_accessories:av});onUpdate({...user,avatar:av});toast("Avatar saved!");}catch(e){toast("Error");}setSaving(false);};return(<div style={{paddingBottom:100,background:S.bg,minHeight:"100vh"}}><SCard style={{marginBottom:14,textAlign:"center"}}><div style={{display:"flex",justifyContent:"center",marginBottom:12}}><Av av={av} sz={90}/></div><div style={{color:S.text,fontWeight:800,fontSize:18}}>{user.name}</div><div style={{color:S.accent,fontSize:13,marginTop:2}}>{STAFF_ROLES[user.role]}</div><div style={{color:S.muted,fontSize:12,marginTop:2}}>{user.project} · {user.gameId}</div></SCard><SCard><div style={{color:S.muted,fontSize:11,letterSpacing:2,marginBottom:12}}>CHOOSE YOUR AVATAR</div><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>{BASES.map(b=>(<div key={b.id} onClick={()=>setAv(p=>({...p,base:b.id}))} style={{padding:13,borderRadius:12,border:`2px solid ${av.base===b.id?S.accent:S.border}`,background:av.base===b.id?`${S.accent}18`:S.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:36}}>{b.emoji}</div><div style={{color:S.text,fontWeight:700,fontSize:13,marginTop:5}}>{b.label}</div></div>))}</div><SBtn onClick={saveAv} disabled={saving} style={{width:"100%",padding:11,marginTop:12}}>{saving?"Saving...":"SAVE AVATAR"}</SBtn></SCard></div>);}

function StaffAdminPanel({cu,allStaff,toast,reloadStaff}){
  const [showExcel,setShowExcel]=useState(false);
  const [form,setForm]=useState({gameId:"",password:"",role:"team_coach",project:""});
  const [filter,setFilter]=useState("active");
  const [loading,setLoading]=useState(false);
  const [expandedId,setExpandedId]=useState(null);
  const [expandMode,setExpandMode]=useState(null);
  const [stats,setStats]=useState({});
  const [statsLoading,setStatsLoading]=useState(true);
  const [editForm,setEditForm]=useState({});
  const [grantForm,setGrantForm]=useState({});
  const [permsForm,setPermsForm]=useState({});
  const [resetId,setResetId]=useState(null);
  const [newPw,setNewPw]=useState("");
  const inp={width:"100%",border:`1px solid ${S.border}`,borderRadius:8,padding:"9px 11px",fontSize:13,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:S.bg,color:S.text};
  const roleColor={team_coach:S.accent,quality_coach:S.green,training_coach:S.purple,manager:S.yellow,training_manager:"#f97316",superadmin:S.red};
  const qBtn=(active,color)=>({padding:"5px 9px",borderRadius:7,border:`1px solid ${active?color:S.border}`,background:active?`${color}22`:S.bgCard,color:active?color:S.muted,fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:"inherit"});
  const SRC={auto_kpi:"📊",manual_bonus:"💰",coaching_session:"🎯",innovation:"🚀",store_purchase:"🛒"};

  useEffect(()=>{loadStats();},[allStaff.length]);

  const loadStats=async()=>{
    setStatsLoading(true);
    const [acts,sessions,kudos,ptsLog]=await Promise.all([
      sbFetch("staff_activities?select=staff_game_id,status&limit=2000").catch(()=>[]),
      sbFetch("coaching_sessions?select=coach_game_id,status&limit=2000").catch(()=>[]),
      sbFetch("staff_kudos?select=recipient_id,kudo_type&status=eq.approved&limit=2000").catch(()=>[]),
      sbFetch("staff_points_log?select=staff_game_id,points,description,source,created_at,week&status=eq.approved&order=created_at.desc&limit=3000").catch(()=>[]),
    ]);
    const map={};
    allStaff.forEach(u=>{
      const gid=u.gameId;
      const uActs=(acts||[]).filter(a=>a.staff_game_id===gid);
      const uSess=(sessions||[]).filter(s=>s.coach_game_id===gid);
      const uKudos=(kudos||[]).filter(k=>k.recipient_id===u.id);
      const uLog=(ptsLog||[]).filter(p=>p.staff_game_id===gid);
      map[gid]={approved:uActs.filter(a=>a.status==="approved").length,pending:uActs.filter(a=>a.status==="pending").length,sessions:uSess.filter(s=>s.status==="completed").length,kudos:uKudos.length,log:uLog.slice(0,15)};
    });
    setStats(map);setStatsLoading(false);
  };

  const createStaff=async()=>{if(!form.gameId.trim()||!form.password.trim()||!form.project.trim()){toast("Complete Game ID, password and project");return;}if(allStaff.find(s=>s.gameId===form.gameId.trim())){toast("Error: Game ID already exists");return;}setLoading(true);try{await staffDb.create({game_id:form.gameId.trim(),username:form.gameId.trim(),full_name:form.gameId.trim(),password_hash:form.password,role:form.role,project:form.project,is_active:true,level:1,coins:0});await reloadStaff();setForm({gameId:"",password:"",role:"team_coach",project:""});toast(`${form.gameId} created`);}catch(e){toast("Error: "+e.message);}setLoading(false);};
  const toggleActive=async(u)=>{try{await staffDb.update(u.id,{is_active:!u.active});await reloadStaff();toast(u.active?"Deactivated":"Activated");}catch(e){toast("Error");}};
  const deleteStaff=async(u)=>{if(!window.confirm(`Delete ${u.gameId}? This cannot be undone.`))return;try{await sbFetch(`staff_profiles?id=eq.${u.id}`,{method:"DELETE"});await reloadStaff();toast(`${u.gameId} deleted`);}catch(e){toast("Error: "+e.message);}};
  const savePw=async(u)=>{if(!newPw.trim()||newPw.length<4){toast("Minimum 4 characters");return;}try{await staffDb.update(u.id,{password_hash:newPw.trim(),needs_pw_change:true,temp_pw:newPw.trim()});await reloadStaff();setResetId(null);setNewPw("");toast("Password set");}catch(e){toast("Error");}};
  const saveEdit=async(u)=>{const ef=editForm[u.gameId]||{};try{await staffDb.update(u.id,{role:ef.role||u.role,project:ef.project??u.project});await reloadStaff();toast(`Updated ${u.gameId}`);setExpandedId(null);setExpandMode(null);}catch(e){toast("Error: "+e.message);}};
  const savePerms=async(u)=>{
    const selected=permsForm[u.gameId]||[];
    // All boxes checked = no restriction (store null) instead of the full list,
    // so a new nav item added later shows up for them automatically.
    const value=selected.length>=STAFF_NAV_ITEMS.length?null:selected;
    try{await staffDb.update(u.id,{nav_permissions:value});await reloadStaff();toast(`Permisos actualizados: ${u.gameId}`);setExpandedId(null);setExpandMode(null);}catch(e){toast("Error: "+e.message);}
  };
  const resetStats=async(u)=>{if(!window.confirm(`Reset coins AND points for ${u.gameId}?`))return;try{await sbFetch(`staff_profiles?id=eq.${u.id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({coins:0})});const curPts=u.monthPts||0;if(curPts>0)await sbFetch("staff_points_log",{method:"POST",prefer:"return=minimal",body:JSON.stringify({staff_game_id:u.gameId,points:-curPts,source:"manual_bonus",description:`🔄 Reset (SA: ${cu.gameId})`,status:"approved",created_at:new Date().toISOString()})});await reloadStaff();await loadStats();toast(`Reset: ${u.gameId}`);}catch(e){toast("Error: "+e.message);}};
  const grantPoints=async(u)=>{const gf=grantForm[u.gameId]||{};const pts=Number(gf.pts);if(!pts||!gf.reason?.trim()){toast("Completa puntos y motivo");return;}try{await sbFetch("staff_points_log",{method:"POST",prefer:"return=minimal",body:JSON.stringify({staff_game_id:u.gameId,points:pts,source:"manual_bonus",description:`💰 ${gf.reason} (SA: ${cu.gameId})`,status:"approved",granted_by:cu.gameId,created_at:new Date().toISOString()})});await sbFetch(`staff_profiles?id=eq.${u.id}`,{method:"PATCH",prefer:"return=minimal",body:JSON.stringify({coins:(u.coins||0)+pts})});await reloadStaff();await loadStats();setGrantForm(p=>({...p,[u.gameId]:{}}));toast(`+${pts} → ${u.gameId}`);}catch(e){toast("Error: "+e.message);}};
  const toggleExpand=(gid,mode)=>{if(expandedId===gid&&expandMode===mode){setExpandedId(null);setExpandMode(null);}else{setExpandedId(gid);setExpandMode(mode);}};
  const filtered=allStaff.filter(u=>filter==="active"?u.active:!u.active);

  return(
    <div style={{paddingBottom:100,background:S.bg,minHeight:"100vh"}}>
      {showExcel&&<ExcelUpload onClose={async()=>{setShowExcel(false);await reloadStaff();}}/>}
      <SCard style={{marginBottom:14,background:`linear-gradient(135deg,${S.accentDk},${S.purple})`,border:"none"}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
          <div style={{display:"flex",alignItems:"center",gap:10}}><div style={{fontSize:30}}>⚡</div><div><div style={{color:S.text,fontWeight:800,fontSize:17}}>SUPER ADMIN PANEL</div><div style={{color:S.muted,fontSize:12}}>{cu.name}</div></div></div>
          <SBtn onClick={()=>setShowExcel(true)} color={S.green} style={{flexShrink:0,fontSize:12}}>📊 Cargar Excel</SBtn>
        </div>
      </SCard>
      <SCard style={{marginBottom:14,border:`1px solid ${S.accent}44`}}>
        <div style={{color:S.accent,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:12}}>CREATE STAFF USER</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
          <div><div style={{color:S.muted,fontSize:10,marginBottom:3}}>GAME ID</div><input value={form.gameId} onChange={e=>setForm(p=>({...p,gameId:e.target.value}))} style={inp} placeholder="ej. TC-001 o CM.SANCHEZ"/></div>
          <div><div style={{color:S.muted,fontSize:10,marginBottom:3}}>PASSWORD</div><input value={form.password} onChange={e=>setForm(p=>({...p,password:e.target.value}))} style={inp} placeholder="Initial password"/></div>
          <div><div style={{color:S.muted,fontSize:10,marginBottom:3}}>ROLE</div><select value={form.role} onChange={e=>setForm(p=>({...p,role:e.target.value}))} style={inp}>{Object.entries(STAFF_ROLES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
          <div><div style={{color:S.muted,fontSize:10,marginBottom:3}}>PROJECT</div><input value={form.project} onChange={e=>setForm(p=>({...p,project:e.target.value}))} style={inp} placeholder="Project name"/></div>
        </div>
        <SBtn onClick={createStaff} disabled={loading} style={{width:"100%",padding:11}}>{loading?"Creating...":"CREATE USER"}</SBtn>
      </SCard>
      <div style={{display:"flex",gap:0,marginBottom:14,borderRadius:10,overflow:"hidden",border:`1px solid ${S.border}`}}>
        {[{k:"active",label:"Active",count:allStaff.filter(u=>u.active).length,color:S.green},{k:"inactive",label:"Inactive",count:allStaff.filter(u=>!u.active).length,color:S.red}].map(t=>(
          <button key={t.k} onClick={()=>setFilter(t.k)} style={{flex:1,padding:"10px 8px",background:filter===t.k?`${t.color}22`:S.bgCard,border:"none",borderRight:t.k==="active"?`1px solid ${S.border}`:"none",cursor:"pointer",fontFamily:"inherit"}}>
            <div style={{fontWeight:900,fontSize:20,color:filter===t.k?t.color:S.muted}}>{t.count}</div>
            <div style={{fontSize:11,fontWeight:700,color:filter===t.k?t.color:S.muted}}>{t.label.toUpperCase()}</div>
          </button>
        ))}
      </div>
      {filtered.map(u=>{
        const st=stats[u.gameId]||{};
        const isExp=expandedId===u.gameId;
        const ef=editForm[u.gameId]||{};
        const gf=grantForm[u.gameId]||{};
        const rc=roleColor[u.role]||S.accent;
        return(
          <SCard key={u.id} style={{marginBottom:10,opacity:u.active?1:0.65,border:`1px solid ${isExp?`${rc}44`:S.border}`}}>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <div style={{width:40,height:40,borderRadius:"50%",background:`${rc}22`,border:`1px solid ${rc}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,flexShrink:0}}>{ROLE_EMOJI[u.role]||"👤"}</div>
              <div style={{flex:1,minWidth:0}}>
                <div style={{color:S.text,fontWeight:700,fontSize:14}}>{u.name}</div>
                <div style={{display:"flex",gap:5,flexWrap:"wrap",marginTop:3}}>
                  <STag color={rc}>{STAFF_ROLES[u.role]}</STag>
                  <STag color={S.muted}>{u.project}</STag>
                  <STag color={u.active?S.green:S.red}>{u.active?"ACTIVE":"INACTIVE"}</STag>
                </div>
              </div>
              {u.id!==cu.id&&(
                <div style={{display:"flex",flexDirection:"column",gap:5,flexShrink:0}}>
                  <SBtn onClick={()=>toggleActive(u)} color={u.active?S.red:S.green} sm>{u.active?"Deactivate":"Activate"}</SBtn>
                  <SBtn onClick={()=>{setResetId(resetId===u.id?null:u.id);setNewPw("");}} color={S.yellow} sm>Password</SBtn>
                  <SBtn onClick={()=>deleteStaff(u)} color={S.red} sm>Delete</SBtn>
                </div>
              )}
            </div>
            {/* Stats grid */}
            <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:6,marginTop:12}}>
              {[
                {icon:"🪙",label:"Coins",val:u.coins??0,color:S.yellow},
                {icon:"📊",label:"Puntos",val:u.monthPts??0,color:S.green},
                {icon:"⚡",label:"Act OK",val:statsLoading?"-":(st.approved??0),color:S.accent},
                {icon:"🎯",label:"Sessions",val:statsLoading?"-":(st.sessions??0),color:S.purple},
                {icon:"👏",label:"Kudos",val:statsLoading?"-":(st.kudos??0),color:"#f472b6"},
              ].map(item=>(
                <div key={item.label} style={{background:`${item.color}12`,border:`1px solid ${item.color}28`,borderRadius:8,padding:"6px 4px",textAlign:"center"}}>
                  <div style={{fontSize:14}}>{item.icon}</div>
                  <div style={{color:item.color,fontWeight:900,fontSize:16,lineHeight:1.2}}>{item.val}</div>
                  <div style={{color:S.muted,fontSize:9,marginTop:1}}>{item.label}</div>
                </div>
              ))}
            </div>
            {!statsLoading&&(st.pending||0)>0&&(
              <div style={{marginTop:8,display:"inline-block",padding:"3px 10px",background:`${S.yellow}18`,borderRadius:6,border:`1px solid ${S.yellow}33`,fontSize:11,color:S.yellow}}>
                ⏳ {st.pending} actividad{st.pending!==1?"es":""} pendiente{st.pending!==1?"s":""}
              </div>
            )}
            {/* Action buttons */}
            {u.id!==cu.id&&(
              <div style={{display:"flex",gap:5,marginTop:10,flexWrap:"wrap"}}>
                <button onClick={()=>toggleExpand(u.gameId,"history")} style={qBtn(isExp&&expandMode==="history",S.accent)}>📋 Historial</button>
                <button onClick={()=>{toggleExpand(u.gameId,"grant");setGrantForm(p=>({...p,[u.gameId]:{pts:"",reason:""}}));}} style={qBtn(isExp&&expandMode==="grant",S.green)}>💰 Dar puntos</button>
                <button onClick={()=>{toggleExpand(u.gameId,"edit");setEditForm(p=>({...p,[u.gameId]:{role:u.role,project:u.project}}));}} style={qBtn(isExp&&expandMode==="edit",S.yellow)}>✏️ Editar</button>
                <button onClick={()=>{toggleExpand(u.gameId,"perms");setPermsForm(p=>({...p,[u.gameId]:u.navPermissions||STAFF_NAV_ITEMS.map(n=>n.id)}));}} style={qBtn(isExp&&expandMode==="perms",S.purple)}>🔐 Permisos</button>
                <button onClick={()=>resetStats(u)} style={qBtn(false,"#f97316")}>🔄 Reset</button>
              </div>
            )}
            {/* Password reset */}
            {resetId===u.id&&(
              <div style={{marginTop:10,padding:"12px 14px",background:`${S.yellow}18`,borderRadius:10,border:`1px solid ${S.yellow}44`,display:"flex",gap:8,alignItems:"flex-end"}}>
                <div style={{flex:1}}><div style={{color:S.yellow,fontSize:11,fontWeight:700,marginBottom:4}}>TEMP PASSWORD</div><input type="text" value={newPw} onChange={e=>setNewPw(e.target.value)} style={inp}/></div>
                <SBtn onClick={()=>savePw(u)} color={S.green} sm>Save</SBtn>
                <SBtn onClick={()=>setResetId(null)} color={S.muted} sm>✕</SBtn>
              </div>
            )}
            {/* Historial */}
            {isExp&&expandMode==="history"&&(
              <div style={{marginTop:12,borderTop:`1px solid ${S.border}`,paddingTop:12}}>
                <div style={{color:S.muted,fontSize:10,fontWeight:700,letterSpacing:1,marginBottom:8}}>HISTORIAL DE PUNTOS (últimos 15)</div>
                {(st.log||[]).length===0&&<div style={{color:S.muted,fontSize:12}}>Sin registros.</div>}
                {(st.log||[]).map((p,i)=>(
                  <div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"5px 0",borderBottom:i<(st.log||[]).length-1?`1px solid ${S.border}`:"none"}}>
                    <div>
                      <div style={{color:S.text,fontSize:12}}>{SRC[p.source]||"•"} {(p.description||"").replace(/^[📊💰🎯🚀🛒🔄]\s*/,"")}</div>
                      <div style={{color:S.muted,fontSize:10}}>{new Date(p.created_at).toLocaleDateString("es-MX")}{p.week?` · ${p.week}`:""}</div>
                    </div>
                    <span style={{color:p.points>=0?S.green:S.red,fontWeight:900,fontSize:13,flexShrink:0,marginLeft:8}}>{p.points>=0?"+":""}{p.points}🪙</span>
                  </div>
                ))}
              </div>
            )}
            {/* Dar puntos */}
            {isExp&&expandMode==="grant"&&(
              <div style={{marginTop:12,borderTop:`1px solid ${S.border}`,paddingTop:12}}>
                <div style={{color:S.muted,fontSize:10,fontWeight:700,letterSpacing:1,marginBottom:8}}>OTORGAR PUNTOS</div>
                <div style={{display:"grid",gridTemplateColumns:"90px 1fr",gap:8,marginBottom:8}}>
                  <div><div style={{color:S.muted,fontSize:10,marginBottom:3}}>PUNTOS</div><input type="number" value={gf.pts||""} onChange={e=>setGrantForm(p=>({...p,[u.gameId]:{...gf,pts:e.target.value}}))} style={inp} placeholder="10"/></div>
                  <div><div style={{color:S.muted,fontSize:10,marginBottom:3}}>MOTIVO</div><input value={gf.reason||""} onChange={e=>setGrantForm(p=>({...p,[u.gameId]:{...gf,reason:e.target.value}}))} style={inp} placeholder="Descripción del bono"/></div>
                </div>
                <SBtn onClick={()=>grantPoints(u)} color={S.green} style={{width:"100%"}} sm>Otorgar puntos</SBtn>
              </div>
            )}
            {/* Editar */}
            {isExp&&expandMode==="edit"&&(
              <div style={{marginTop:12,borderTop:`1px solid ${S.border}`,paddingTop:12}}>
                <div style={{color:S.muted,fontSize:10,fontWeight:700,letterSpacing:1,marginBottom:8}}>EDITAR USUARIO</div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:8}}>
                  <div><div style={{color:S.muted,fontSize:10,marginBottom:3}}>ROL</div><select value={ef.role||u.role} onChange={e=>setEditForm(p=>({...p,[u.gameId]:{...ef,role:e.target.value}}))} style={inp}>{Object.entries(STAFF_ROLES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
                  <div><div style={{color:S.muted,fontSize:10,marginBottom:3}}>PROYECTO</div><input value={ef.project??u.project} onChange={e=>setEditForm(p=>({...p,[u.gameId]:{...ef,project:e.target.value}}))} style={inp}/></div>
                </div>
                <div style={{display:"flex",gap:8}}>
                  <SBtn onClick={()=>saveEdit(u)} color={S.green} sm style={{flex:1}}>Guardar</SBtn>
                  <SBtn onClick={()=>setExpandedId(null)} color={S.muted} sm>Cancelar</SBtn>
                </div>
              </div>
            )}
            {/* Permisos por persona */}
            {isExp&&expandMode==="perms"&&(
              <div style={{marginTop:12,borderTop:`1px solid ${S.border}`,paddingTop:12}}>
                <div style={{color:S.muted,fontSize:10,fontWeight:700,letterSpacing:1,marginBottom:4}}>QUÉ PUEDE VER {u.gameId}</div>
                <div style={{color:S.muted,fontSize:11,marginBottom:10}}>Desmarca lo que no necesite ver — nunca puede ganar acceso a más de lo que su rol ya permite.</div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6,marginBottom:10}}>
                  {STAFF_NAV_ITEMS.map(item=>{
                    const checked=(permsForm[u.gameId]||[]).includes(item.id);
                    return(
                      <label key={item.id} style={{display:"flex",alignItems:"center",gap:6,padding:"6px 8px",borderRadius:7,background:checked?`${S.purple}18`:S.bg,border:`1px solid ${checked?S.purple:S.border}`,cursor:"pointer",fontSize:12,color:checked?S.text:S.muted}}>
                        <input type="checkbox" checked={checked} onChange={e=>{
                          setPermsForm(p=>{
                            const cur=p[u.gameId]||[];
                            const next=e.target.checked?[...cur,item.id]:cur.filter(id=>id!==item.id);
                            return {...p,[u.gameId]:next};
                          });
                        }}/>
                        {item.label}
                      </label>
                    );
                  })}
                </div>
                <div style={{display:"flex",gap:8}}>
                  <SBtn onClick={()=>savePerms(u)} color={S.purple} sm style={{flex:1}}>Guardar permisos</SBtn>
                  <SBtn onClick={()=>setExpandedId(null)} color={S.muted} sm>Cancelar</SBtn>
                </div>
              </div>
            )}
          </SCard>
        );
      })}
    </div>
  );
}

// ─── ROOT APP ─────────────────────────────────────────────────────────────────
// ─── STAFF: "MY AGENTS" VIEWS ─────────────────────────────────────────────────
// The only things staff sees for now (plus Kudos): a ranking of the agents
// assigned to them and what those agents joined. Assignment comes from the
// weekly Excel (weekly_metrics.coach / qa_coach / manager_game_id) using each
// agent's most recent row. Training roles and superadmin have no column of
// their own, so they see every agent.
const MY_AGENT_FIELD={team_coach:"coach",quality_coach:"qa_coach",manager:"manager_game_id"};
function useMyAgents(user,allUsers,allStaff){
  const [st,setSt]=useState({loading:true,rows:[],all:!MY_AGENT_FIELD[user?.role]});
  useEffect(()=>{let live=true;(async()=>{
    try{
      const wm=await sbAll("weekly_metrics?select=game_id,week,qa_pts,aht_pts,attendance_pts,coach,qa_coach,manager_game_id&order=week.desc,id.asc").catch(()=>[]);
      const field=MY_AGENT_FIELD[user?.role];
      const me=String(user?.gameId||user?.game_id||user?.username||"").toUpperCase();
      const byAgent={};
      (wm||[]).forEach(r=>{
        const k=String(r.game_id||"").toUpperCase();if(!k)return;
        const a=byAgent[k]||(byAgent[k]={gameId:r.game_id,pts:0,latest:r});
        a.pts+=(r.qa_pts||0)+(r.aht_pts||0)+(r.attendance_pts||0);
      });
      const profByGid={};(allUsers||[]).forEach(u=>{if(u.game_id)profByGid[String(u.game_id).toUpperCase()]=u;});
      // Sin semanas cargadas (p.ej. justo después de iniciar un trimestre) la asignación sale del perfil:
      // coach_id y qa_coach; el manager se deduce del manager del coach del agente.
      const staffByGid={};(allStaff||[]).forEach(t=>{if(t.gameId)staffByGid[String(t.gameId).toUpperCase()]=t;});
      Object.entries(profByGid).forEach(([k,u])=>{
        if(byAgent[k]||!u.active||u.role!=="user")return;
        const coachStaff=staffByGid[String(u.coach_id||"").toUpperCase()];
        const mgr=coachStaff?.managerId&&(allStaff||[]).find(t=>t.id===coachStaff.managerId);
        byAgent[k]={gameId:u.game_id,pts:0,latest:{coach:u.coach_id||"",qa_coach:u.qa_coach||"",manager_game_id:mgr?.gameId||""}};
      });
      let rows=Object.entries(byAgent).map(([k,a])=>({gameId:a.gameId,key:k,pts:a.pts,latest:a.latest,prof:profByGid[k]}));
      rows=rows.filter(r=>!r.prof||r.prof.active!==false);
      if(field)rows=rows.filter(r=>String(r.latest[field]||"").toUpperCase()===me);
      rows=rows.map(r=>({gameId:r.gameId,key:r.key,pts:r.pts,name:r.prof?.name||r.gameId,}));
      rows.sort((a,b)=>b.pts-a.pts);
      if(live)setSt({loading:false,rows,all:!field});
    }catch(e){if(live)setSt({loading:false,rows:[],all:!MY_AGENT_FIELD[user?.role]});}
  })();return()=>{live=false;};},[user?.role,user?.gameId,user?.game_id,user?.username,allUsers]);
  return st;
}

function StaffMyAgents({user,allUsers,allStaff}){
  const {loading,rows,all}=useMyAgents(user,allUsers,allStaff);
  return(
    <div style={{paddingBottom:100}}>
      <SCard style={{marginBottom:14}}>
        <div style={{color:S.text,fontWeight:800,fontSize:18}}>🏆 My agents</div>
        <div style={{color:S.muted,fontSize:12,marginTop:2}}>{all?"All agents":"Agents assigned to you"} · performance points ({rows.length})</div>
      </SCard>
      {loading&&<div style={{textAlign:"center",padding:40,color:S.muted}}>Loading...</div>}
      {!loading&&rows.length===0&&<SCard><div style={{textAlign:"center",color:S.muted,padding:20,fontSize:13}}>No agents assigned to you yet. They show up after the next weekly upload.</div></SCard>}
      {rows.map((r,i)=>(
        <SCard key={r.key} style={{marginBottom:8,padding:"11px 14px",display:"flex",alignItems:"center",gap:12}}>
          <div style={{width:28,textAlign:"center",fontWeight:900,fontSize:i<3?20:13,color:i<3?S.yellow:S.muted}}>{i<3?["🥇","🥈","🥉"][i]:i+1}</div>
          <div style={{flex:1,minWidth:0}}>
            <div style={{color:S.text,fontWeight:700,fontSize:14,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{r.name}</div>
            <div style={{color:S.muted,fontSize:11}}>{r.gameId}</div>
          </div>
          <div style={{color:S.accent,fontWeight:900,fontSize:18}}>{r.pts}</div>
        </SCard>
      ))}
    </div>
  );
}

function StaffMyActivities({user,allUsers,allStaff}){
  const {loading:agLoading,rows:agents,all}=useMyAgents(user,allUsers,allStaff);
  const [acts,setActs]=useState([]);const [regs,setRegs]=useState([]);const [loading,setLoading]=useState(true);
  useEffect(()=>{(async()=>{
    try{
      const [a,r]=await Promise.all([
        sbFetch("activities?active=eq.true&select=id,title,coins&order=created_at.desc").catch(()=>[]),
        sbAll("activity_registrations?select=activity_id,game_id,status&order=id.asc").catch(()=>[]),
      ]);
      setActs(a||[]);setRegs(r||[]);
    }catch(e){}
    setLoading(false);
  })();},[]);
  const mine=new Set(agents.map(a=>a.key));
  const myRegs=regs.filter(r=>mine.has(String(r.game_id||"").toUpperCase())&&r.status!=="rejected");
  const joinedBy=id=>new Set(myRegs.filter(r=>r.activity_id===id).map(r=>String(r.game_id).toUpperCase())).size;
  const perAgent=agents.map(a=>({...a,joined:new Set(myRegs.filter(r=>String(r.game_id).toUpperCase()===a.key).map(r=>r.activity_id)).size})).sort((x,y)=>x.joined-y.joined||x.name.localeCompare(y.name));
  return(
    <div style={{paddingBottom:100}}>
      <SCard style={{marginBottom:14}}>
        <div style={{color:S.text,fontWeight:800,fontSize:18}}>🎉 Activities</div>
        <div style={{color:S.muted,fontSize:12,marginTop:2}}>What {all?"the agents":"your agents"} joined · {agents.length} agents</div>
      </SCard>
      {(loading||agLoading)&&<div style={{textAlign:"center",padding:40,color:S.muted}}>Loading...</div>}
      {!loading&&!agLoading&&(<>
        {acts.length===0&&<SCard><div style={{textAlign:"center",color:S.muted,padding:20,fontSize:13}}>No open activities right now.</div></SCard>}
        {acts.map(a=>(
          <SCard key={a.id} style={{marginBottom:8,padding:"11px 14px",display:"flex",alignItems:"center",gap:12}}>
            <div style={{flex:1,minWidth:0,color:S.text,fontWeight:700,fontSize:14}}>{a.title}</div>
            <div style={{color:S.muted,fontSize:12,whiteSpace:"nowrap"}}>{joinedBy(a.id)} of {agents.length}</div>
            {a.coins>0&&<div style={{color:S.yellow,fontWeight:800,fontSize:13,whiteSpace:"nowrap"}}>+{a.coins} 🪙</div>}
          </SCard>
        ))}
        {perAgent.length>0&&acts.length>0&&(
          <SCard style={{marginTop:14}}>
            <div style={{color:S.accent,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:10}}>PER AGENT (FEWEST FIRST)</div>
            {perAgent.slice(0,40).map(a=>(
              <div key={a.key} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderTop:`1px solid ${S.border}`,fontSize:13}}>
                <span style={{color:S.text}}>{a.name}</span>
                <span style={{color:a.joined===0?S.yellow:S.green,fontWeight:700}}>{a.joined} joined</span>
              </div>
            ))}
            {perAgent.length>40&&<div style={{color:S.muted,fontSize:11,paddingTop:8,borderTop:`1px solid ${S.border}`}}>Showing the 40 with the fewest activities of {perAgent.length}.</div>}
          </SCard>
        )}
      </>)}
    </div>
  );
}

// Any staff member can recognize any agent (same +1 / +5 coin kudos agents
// already get from admins). Agents only — staff-to-staff kudos stay hidden.
function StaffAgentKudos({cu,allUsers,toast,reloadUsers}){
  const [who,setWho]=useState("");const [gold,setGold]=useState(false);const [reason,setReason]=useState("");const [busy,setBusy]=useState(false);
  const agents=(allUsers||[]).filter(u=>u.active&&u.role==="user");
  const label=u=>`${u.name} · ${u.game_id||u.username}${u.project?` · ${u.project}`:""}`;
  const inp={width:"100%",border:`1px solid ${S.border}`,borderRadius:8,padding:"9px 11px",fontSize:13,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:S.bg,color:S.text};
  const send=async()=>{
    const target=agents.find(u=>label(u)===who);
    if(!target){toast("Pick an agent from the list");return;}
    if(!reason.trim()){toast("Write the reason");return;}
    setBusy(true);
    try{
      const pts=gold?5:1;
      await db.createKudo({from_user_id:cu.id,to_user_id:target.id,reason:reason.trim(),category:"general",points_given:pts});
      await db.updateUser(target.id,{kudos:(target.kudos||0)+(gold?0:1),gold_kudos:(target.gold_kudos||0)+(gold?1:0)});
      await db.createNotif({recipient_id:target.id,title:gold?"Gold Kudo! 🌟":"Kudo! 👏",message:`${cu.gameId||cu.name} te reconoció: "${reason.trim()}" — +${pts} coins`,type:"kudos"});
      await reloadUsers();
      setWho("");setReason("");setGold(false);
      toast("Kudo sent!");
    }catch(e){toast("Error sending kudo");}
    setBusy(false);
  };
  return(
    <div style={{paddingBottom:100}}>
      <SCard style={{marginBottom:14}}>
        <div style={{color:S.text,fontWeight:800,fontSize:18}}>👏 Kudos</div>
        <div style={{color:S.muted,fontSize:12,marginTop:2}}>Recognize any agent</div>
      </SCard>
      <SCard>
        <div style={{marginBottom:10}}>
          <div style={{color:S.muted,fontSize:11,marginBottom:4}}>AGENT</div>
          <input list="kudo-agents" value={who} onChange={e=>setWho(e.target.value)} style={inp} placeholder="Type a name to search..."/>
          <datalist id="kudo-agents">{agents.map(u=><option key={u.id} value={label(u)}/>)}</datalist>
        </div>
        <div style={{display:"flex",gap:8,marginBottom:12}}>
          <div onClick={()=>setGold(false)} style={{flex:1,padding:10,borderRadius:9,border:`1.5px solid ${!gold?S.accent:S.border}`,background:!gold?`${S.accent}18`:S.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:22}}>👏</div><div style={{color:S.text,fontWeight:700,fontSize:12}}>Kudo (+1)</div></div>
          <div onClick={()=>setGold(true)} style={{flex:1,padding:10,borderRadius:9,border:`1.5px solid ${gold?S.yellow:S.border}`,background:gold?`${S.yellow}18`:S.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:22}}>🌟</div><div style={{color:S.text,fontWeight:700,fontSize:12}}>Gold (+5)</div></div>
        </div>
        <div style={{marginBottom:12}}>
          <div style={{color:S.muted,fontSize:11,marginBottom:4}}>REASON</div>
          <textarea value={reason} onChange={e=>setReason(e.target.value)} rows={3} style={{...inp,resize:"vertical"}} placeholder="Why do they deserve it?"/>
        </div>
        <SBtn onClick={send} disabled={busy} style={{width:"100%"}}>{busy?"Sending...":"Send kudo"}</SBtn>
      </SCard>
    </div>
  );
}

function YuritoKudos({cu,allUsers,allStaff,toast,reloadUsers}){
  const [tab,setTab]=useState("agents");
  const [toId,setToId]=useState("");
  const [gold,setGold]=useState(false);
  const [reason,setReason]=useState("");
  const inp={width:"100%",border:`1px solid ${S.border}`,borderRadius:8,padding:"9px 11px",fontSize:13,outline:"none",fontFamily:"inherit",boxSizing:"border-box",background:S.bg,color:S.text};
  const send=async()=>{
    if(!toId||!reason.trim()){toast("Complete all fields");return;}
    try{
      if(tab==="agents"){
        const target=allUsers.find(u=>u.id===toId);
        if(!target)return;
        const pts=gold?5:1;
        await db.createKudo({from_user_id:cu.id,to_user_id:target.id,reason,category:"general",points_given:pts});
        await db.updateUser(target.id,{kudos:(target.kudos||0)+(gold?0:1),gold_kudos:(target.gold_kudos||0)+(gold?1:0)});
        await db.createNotif({recipient_id:target.id,title:gold?"Gold Kudo! 🌟":"Kudo! 👏",message:`${cu.gameId} te reconoció: "${reason}"`,type:"kudos"});
        await reloadUsers();
      }else{
        const target=allStaff.find(u=>u.id===toId);
        if(!target)return;
        await staffDb.createKudo({recipient_id:target.id,given_by:cu.id,kudo_type:gold?"gold":"regular",reason,points_awarded:gold?5:1,status:"approved"});
      }
      setToId("");setReason("");setGold(false);
      toast("Kudo sent!");
    }catch(e){toast("Error sending kudo");}
  };
  return(
    <div style={{paddingBottom:100,background:S.bg,minHeight:"100vh"}}>
      <SCard style={{marginBottom:14,background:`linear-gradient(135deg,${S.accentDk},${S.purple})`,border:"none"}}>
        <div style={{fontSize:28,marginBottom:4}}>👏</div>
        <div style={{color:S.text,fontWeight:800,fontSize:18}}>Send Kudos</div>
        <div style={{color:"#a5b4fc",fontSize:12,marginTop:2}}>Recognize agents and staff</div>
      </SCard>
      <div style={{display:"flex",gap:6,marginBottom:14}}>
        {[{id:"agents",label:"🏆 Agents"},{id:"staff",label:"⚡ Staff"}].map(t=>(
          <button key={t.id} onClick={()=>{setTab(t.id);setToId("");}} style={{padding:"8px 16px",borderRadius:9,border:`1px solid ${tab===t.id?S.accent:S.border}`,background:tab===t.id?`${S.accent}22`:S.card,color:tab===t.id?"#a5b4fc":S.muted,fontWeight:700,fontSize:12,cursor:"pointer",fontFamily:"inherit"}}>{t.label}</button>
        ))}
      </div>
      <SCard>
        <div style={{color:S.accent,fontSize:11,letterSpacing:2,fontWeight:700,marginBottom:14}}>SEND KUDO TO {tab==="agents"?"AGENT":"STAFF"}</div>
        <div style={{marginBottom:10}}>
          <div style={{color:S.muted,fontSize:11,marginBottom:4}}>SELECT</div>
          <select value={toId} onChange={e=>setToId(e.target.value)} style={inp}>
            <option value="">Choose...</option>
            {tab==="agents"?allUsers.filter(u=>u.active&&u.role==="user").map(u=><option key={u.id} value={u.id}>{u.name} · {u.project}</option>):allStaff.filter(u=>u.active&&u.gameId!=="YURITO").map(u=><option key={u.id} value={u.id}>{u.gameId} · {u.role}</option>)}
          </select>
        </div>
        <div style={{display:"flex",gap:8,marginBottom:12}}>
          <div onClick={()=>setGold(false)} style={{flex:1,padding:10,borderRadius:9,border:`1.5px solid ${!gold?S.accent:S.border}`,background:!gold?`${S.accent}18`:S.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:22}}>👏</div><div style={{color:S.text,fontWeight:700,fontSize:12}}>Kudo (+1)</div></div>
          <div onClick={()=>setGold(true)} style={{flex:1,padding:10,borderRadius:9,border:`1.5px solid ${gold?S.yellow:S.border}`,background:gold?`${S.yellow}18`:S.bg,cursor:"pointer",textAlign:"center"}}><div style={{fontSize:22}}>🌟</div><div style={{color:S.text,fontWeight:700,fontSize:12}}>Gold (+5)</div></div>
        </div>
        <div style={{marginBottom:14}}>
          <div style={{color:S.muted,fontSize:11,marginBottom:4}}>REASON</div>
          <textarea value={reason} onChange={e=>setReason(e.target.value)} rows={3} style={{...inp,resize:"vertical"}} placeholder="Why do they deserve this?"/>
        </div>
        <SBtn onClick={send} disabled={!toId||!reason.trim()} style={{width:"100%",padding:12}}>SEND KUDO</SBtn>
      </SCard>
    </div>
  );
}

export default function App(){
  const [users,setUsers]=useState([]);const [prizes,setPrizes]=useState([]);
  const [shop]=useState(DEFAULT_SHOP);const [notifs,setNotifs]=useState([]);
  const [loggedIn,setLoggedIn]=useState(null);const [screen,setScreen]=useState("dashboard");
  const [toastMsg,setToastMsg]=useState("");const [agentWallet,setAgentWallet]=useState(null);const [appLoading,setAppLoading]=useState(true);const [isWide,setIsWide]=useState(typeof window!=="undefined"&&window.innerWidth>=900);
  const [coinSettings,setCoinSettings]=useState<any>({riddle_coins:2,task_coins:2});
  const [allStaff,setAllStaff]=useState([]);const [staffMetrics,setStaffMetrics]=useState([]);
  const [staffPoints,setStaffPoints]=useState(null);const [staffBadges,setStaffBadges]=useState([]);
  const [staffKudos,setStaffKudos]=useState([]);
  const [pendingKudos,setPendingKudos]=useState([]);
  const [staffNotifs,setStaffNotifs]=useState([]);
  const loadStaffNotifs=async(uid)=>{try{const d=await sbFetch(`notifications?recipient_id=eq.${uid}&order=created_at.desc&limit=50`).catch(()=>[]);setStaffNotifs(d||[]);}catch(e){}};const [staffInnovations,setStaffInnovations]=useState([]);

  // Score/Coins data for current agent
  const [availableWeeks,setAvailableWeeks]=useState([]);
  const [selectedWeek,setSelectedWeek]=useState("");
  const [lastEvaluatedWeek,setLastEvaluatedWeek]=useState("");
  const [agentWeeklyMetrics,setAgentWeeklyMetrics]=useState([]);
  const [bulletin,setBulletin]=useState(null);
  const [agentRiddleAnswers,setAgentRiddleAnswers]=useState([]);
  const [agentTaskSubmissions,setAgentTaskSubmissions]=useState([]);
  const [agentActivityRegistrations,setAgentActivityRegistrations]=useState([]);
  const [monthRiddleCount,setMonthRiddleCount]=useState(0);
  const [monthTaskCount,setMonthTaskCount]=useState(0);
  const [agentTotalCoins,setAgentTotalCoins]=useState(0);

  const loadInitialData=async()=>{
    try{
      const [usersData,prizesData,bulletinData,cfgData]=await Promise.all([
        db.getUsers(),db.getPrizes(),db.getBulletin(),
        sbFetch("app_config?key=in.(riddle_coins,task_coins)&select=key,value").catch(()=>[]),
      ]);
      setUsers((usersData||[]).map(adaptProfile));
      setPrizes(prizesData||[]);
      if(bulletinData&&bulletinData[0])setBulletin(bulletinData[0]);
      if(cfgData?.length){
        const rc=cfgData.find(r=>r.key==="riddle_coins");
        const tc=cfgData.find(r=>r.key==="task_coins");
        setCoinSettings({riddle_coins:rc?Number(rc.value):2,task_coins:tc?Number(tc.value):2});
      }
    }catch(e){console.error(e);}
    setAppLoading(false);
  };
  useEffect(()=>{loadInitialData();},[]);
  useEffect(()=>{const h=()=>setIsWide(window.innerWidth>=900);window.addEventListener("resize",h);return()=>window.removeEventListener("resize",h);},[]);

  // Load agent-specific scoring data on login
  const loadAgentScoreData=async(agent)=>{
    if(!agent?.game_id)return;
    const safeGet=async(fn)=>{try{return await fn();}catch(e){return [];}};
    const [wm,ra,ts,riddles,tasks,allWeeksData,ar]=await Promise.all([
      safeGet(()=>db.getWeeklyMetrics(agent.game_id)),
      safeGet(()=>db.getAgentRiddleAnswers(agent.game_id)),
      safeGet(()=>db.getAgentTaskSubmissions(agent.game_id)),
      safeGet(()=>db.getRiddlesMonth()),
      safeGet(()=>db.getTasksMonth()),
      safeGet(()=>db.getAllWeeks()),
      safeGet(()=>db.getAgentActivityRegistrations(agent.game_id)),
    ]);
    const uniqueWeeks=[...new Set((allWeeksData||[]).map((r)=>r.week).filter(Boolean))].sort(compareWeeks).reverse();
    const lastWeek=uniqueWeeks[0]||"";
    setAvailableWeeks(uniqueWeeks);
    setLastEvaluatedWeek(lastWeek);
    setSelectedWeek(lastWeek);
    setAgentWeeklyMetrics([...(wm||[])].sort((a,b)=>compareWeeks(a.week,b.week)));
    setAgentRiddleAnswers(ra||[]);
    setAgentTaskSubmissions(ts||[]);
    setAgentActivityRegistrations(ar||[]);
    const now=new Date();
    const thisMonth=(d)=>{const dt=new Date(d);return dt.getMonth()===now.getMonth()&&dt.getFullYear()===now.getFullYear();};
    const newMonthRiddleCount=(riddles||[]).filter(r=>r.created_at&&thisMonth(r.created_at)).length;
    const newMonthTaskCount=(tasks||[]).filter(t=>t.created_at&&thisMonth(t.created_at)).length;
    setMonthRiddleCount(newMonthRiddleCount);
    setMonthTaskCount(newMonthTaskCount);
    // Cartera: coins ganados (todo el trimestre), saldo (menos canjes de la temporada),
    // canjes usados y racha hacia el siguiente bono.
    const sc=calcScoreCoins(wm||[],ra||[],ts||[],agent.kudos,agent.gold_kudos,agent.referrals,coinSettings,ar||[]);
    setAgentTotalCoins(sc.coins);
    const [myReds,seasonStart,unlocks]=await Promise.all([
      safeGet(()=>db.getMyRedemptions(agent.id)),
      db.getSeasonStart(),
      db.getMyUnlocks(agent.game_id||agent.username||""),
    ]);
    const seasonReds=inSeason(myReds||[],seasonStart);
    const streak=streakProgress((wm||[]).map((r)=>({week:r.week,total:(r.qa_pts||0)+(r.aht_pts||0)+(r.attendance_pts||0),excused:r.attendance_status==="excused"||r.flag==="msl"})));
    setAgentWallet({earned:sc.coins,spent:spentCoins(seasonReds),balance:Math.max(0,sc.coins-spentCoins(seasonReds)),used:usedRedemptions(seasonReds),limit:MAX_REDEMPTIONS+extraRedemptions(unlocks||[],seasonStart),streak});
  };

  const loadNotifs=async(uid)=>{try{const d=await db.getNotifs(uid);setNotifs(d||[]);}catch(e){}};
  useEffect(()=>{
    if(loggedIn?.appType==="agents"){
      loadNotifs(loggedIn.id);
      loadAgentScoreData(loggedIn);
      const i=setInterval(()=>{loadNotifs(loggedIn.id);loadAgentScoreData(loggedIn);},30000);
      return()=>clearInterval(i);
    }
  },[loggedIn?.id]);

  const loadStaffData=async(su)=>{
    try{
      const canReviewAll=su.role==="manager"||su.role==="training_manager"||su.role==="superadmin";
      const [metrics,pts,badges,kudos,innovations,allS]=await Promise.all([
        staffDb.getMetrics(su.role,su.id),staffDb.getPoints(su.id),
        staffDb.getBadges(su.id),staffDb.getKudos(su.id),
        canReviewAll ? staffDb.getAllInnovations() : staffDb.getInnovations(su.id),
        staffDb.getAll(),
      ]);
      setStaffMetrics(metrics||[]);
      // FIX: calculate real points from staff_points_log instead of empty staff_points table
      const myPtsLog=await sbFetch(`staff_points_log?staff_game_id=eq.${encodeURIComponent(su.gameId)}&status=eq.approved&select=points`).catch(()=>[]);
      const myTotalPts=(myPtsLog||[]).reduce((s,p)=>s+(p.points||0),0);
      setStaffPoints({points_month:myTotalPts,points_total:myTotalPts});
      setStaffBadges(badges||[]);setStaffKudos(kudos||[]);
      setStaffInnovations(innovations||[]);
      if(su.role==="manager"||su.role==="superadmin"||su.role==="training_manager"){
        const pk=await staffDb.getAllPendingKudos().catch(()=>[]);
        setPendingKudos(pk||[]);
      };
      // Load monthPts for each staff member
      const ptsLog = await staffDb.getMonthPoints().catch(()=>[]);
      const ptsByGameId = {};
      (ptsLog||[]).forEach(p=>{ ptsByGameId[p.staff_game_id]=(ptsByGameId[p.staff_game_id]||0)+(p.points||0); });
      // Also add kudos points from staff_kudos
      const kudosApproved = await sbFetch("staff_kudos?status=eq.approved&select=recipient_id,points_awarded").catch(()=>[]);
      const kuPtsById = {};
      (kudosApproved||[]).forEach(k=>{ kuPtsById[k.recipient_id]=(kuPtsById[k.recipient_id]||0)+(k.points_awarded||0); });
      setAllStaff((allS||[]).map(p=>{
        const adapted = adaptStaffProfile(p);
        const gamePts = ptsByGameId[adapted.gameId]||0;
        const kudoPts = kuPtsById[adapted.id]||0;
        return {...adapted, monthPts: gamePts+kudoPts};
      }));
    }catch(e){console.error(e);}
  };
  useEffect(()=>{if(loggedIn?.appType==="staff"){loadStaffData(loggedIn);loadStaffNotifs(loggedIn.id);const si=setInterval(()=>loadStaffNotifs(loggedIn.id),30000);return()=>clearInterval(si);}},[loggedIn?.id]);

  const reloadUsers=async()=>{const d=await db.getUsers();setUsers((d||[]).map(adaptProfile));};
  const reloadStaff=async()=>{
    const [d, ptsLog, kudosApproved] = await Promise.all([
      staffDb.getAll(),
      staffDb.getMonthPoints().catch(()=>[]),
      sbFetch("staff_kudos?status=eq.approved&select=recipient_id,points_awarded").catch(()=>[]),
    ]);
    const ptsByGameId={};
    (ptsLog||[]).forEach(p=>{ ptsByGameId[p.staff_game_id]=(ptsByGameId[p.staff_game_id]||0)+(p.points||0); });
    const kuPtsById={};
    (kudosApproved||[]).forEach(k=>{ kuPtsById[k.recipient_id]=(kuPtsById[k.recipient_id]||0)+(k.points_awarded||0); });
    setAllStaff((d||[]).map(p=>{
      const adapted=adaptStaffProfile(p);
      return {...adapted, monthPts:(ptsByGameId[adapted.gameId]||0)+(kuPtsById[adapted.id]||0)};
    }));
  };
  const toast=msg=>setToastMsg(msg);
  const cu=loggedIn?.appType==="agents"?loggedIn:(users.find(u=>u.id===loggedIn?.id)||loggedIn);
  const syncUser=upd=>{setUsers(users.map(u=>u.id===upd.id?upd:u));setLoggedIn(upd);};
  const isAdmin=cu?.role==="admin"||cu?.role==="superadmin";
  const isSA=cu?.role==="superadmin";
  const unread=(notifs||[]).filter(n=>(n.recipient_id===cu?.id||n.toId===cu?.id)&&!n.is_read&&!n.read).length;
  const markNotifRead=async(id)=>{try{await db.markNotifRead(id);setNotifs(notifs.map(n=>n.id===id?{...n,is_read:true}:n));}catch(e){}};
  const markAllRead=async()=>{try{await db.markAllNotifsRead(cu.id);setNotifs(notifs.map(n=>n.recipient_id===cu.id?{...n,is_read:true}:n));}catch(e){}};

  // Score props — last evaluated week for display; level is DB-driven (set by ExcelUpload)
  const agentMetricsFiltered=isSA?(selectedWeek?agentWeeklyMetrics.filter((w)=>w.week===selectedWeek):agentWeeklyMetrics):agentWeeklyMetrics.filter((w)=>w.week===lastEvaluatedWeek);
  const scoreProps={weeklyMetrics:agentMetricsFiltered,riddleAnswers:agentRiddleAnswers,taskSubmissions:agentTaskSubmissions,riddleCount:monthRiddleCount,taskCount:monthTaskCount,coinSettings,wallet:agentWallet,activityRegistrations:agentActivityRegistrations};

  if(appLoading){return(<div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",background:C.bg,flexDirection:"column",gap:16}}><Logo sz={64}/><div style={{fontFamily:"Georgia,serif",fontSize:28,fontWeight:900,color:C.blue,letterSpacing:2}}>PERFORMANCE ARENA</div><div style={{color:C.muted,fontSize:14,marginTop:8}}>Loading...</div></div>);}

  if(!loggedIn){
    const baseStyle=<style>{`*{box-sizing:border-box;margin:0;padding:0}body{font-family:"Segoe UI",system-ui,sans-serif}input,select,textarea{font-family:inherit}@keyframes slideDown{from{opacity:0;transform:translateX(-50%) translateY(-8px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}`}</style>;
    return<>{baseStyle}<UnifiedLogin onLoginAgent={u=>{setLoggedIn(u);setScreen("dashboard");}} onLoginStaff={u=>{setLoggedIn(u);setScreen(u?.gameId==="YURITO"?"dashboard":"myagents");}}/></>;
  }

  // ── STAFF APP ──
  if(loggedIn?.appType==="staff"){
    const isManager=cu?.role==="manager"||cu?.role==="training_manager"||cu?.role==="superadmin";
    const isSAorManager=cu?.role==="superadmin"||cu?.role==="manager";
    const isYurito=cu?.gameId==="YURITO";
    // For now staff only gets "My agents" (ranking + activities of their agents)
    // and Kudos for any agent. Everything else in the staff arena is hidden, not
    // deleted: flip this to false to bring the old menu back.
    const STAFF_ARENA_SIMPLE=true;
    const simpleStaffNav=[{id:"myagents",icon:"🏆",label:"My agents"},{id:"myactivities",icon:"🎉",label:"Activities"},{id:"agentkudos",icon:"👏",label:"Kudos"},{id:"coachrank",icon:"🏅",label:"Coach ranking"},{id:"activities",icon:"⭐",label:"Actividades"},{id:"store",icon:"🏪",label:"Tienda"},
      ...((cu?.role==="superadmin"||cu?.role==="manager"||cu?.role==="training_manager")?[{id:"report",icon:"📊",label:"Reporte"},{id:"admin",icon:"⚙️",label:"Admin"}]:[])];
    const staffNavByRole=isYurito?[{id:"dashboard",icon:"🏠",label:"Home"},{id:"kudos",icon:"👏",label:"Kudos"}]:[
      {id:"dashboard",icon:"🏠",label:"Home"},
      {id:"leaderboard",icon:"🏆",label:"Rankings"},
      {id:"kudos",icon:"👏",label:"Kudos"},
      {id:"innovation",icon:"🚀",label:"Projects"},
      ...(["team_coach","manager","superadmin"].includes(cu?.role)?[{id:"sessions",icon:"🎯",label:"Sessions"}]:[]),
      ...(["team_coach","quality_coach","training_coach","manager","training_manager","superadmin"].includes(cu?.role)?[{id:"activities",icon:"⭐",label:"Actividades"}]:[]),
      {id:"staffnotifs",icon:"🔔",label:"Avisos"},
      {id:"store",icon:"🏪",label:"Tienda"},
      {id:"profile",icon:"🎨",label:"Profile"},
      ...(cu?.role==="superadmin"?[{id:"report",icon:"📊",label:"Reporte"},{id:"admin",icon:"⚙️",label:"Admin"}]:[])];
    // Per-person permissions can only NARROW what the role already sees — never
    // grant more — and "report"/"admin" (superadmin-only) are never filterable.
    const staffNav=(STAFF_ARENA_SIMPLE&&!isYurito)?simpleStaffNav:(!cu?.navPermissions||isYurito)?staffNavByRole:staffNavByRole.filter(item=>item.id==="report"||item.id==="admin"||cu.navPermissions.includes(item.id));
    const staffTitles={coachrank:"Coach ranking",myagents:"My agents",myactivities:"Activities",agentkudos:"Kudos",dashboard:"Dashboard",leaderboard:"Leaderboard",kudos:"Kudos",innovation:"Innovation & AI",sessions:"Coaching Sessions",activities:"Actividades & Puntos",store:"Staff Store",report:"Reporte de Puntos",profile:"Profile",admin:"Admin Panel"};
    return<>
      <style>{`*{box-sizing:border-box;margin:0;padding:0}body{font-family:"Segoe UI",system-ui,sans-serif;background:${S.bg}}input,select,textarea{font-family:inherit}@keyframes slideDown{from{opacity:0;transform:translateX(-50%) translateY(-8px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}`}</style>
      {cu?.needsPwChange&&<TempPwModal user={cu} dark={true} onSave={async pw=>{await staffDb.update(cu.id,{password_hash:pw,needs_pw_change:false,temp_pw:null});setLoggedIn({...cu,needsPwChange:false,tempPw:null});toast("Password updated!");}}/>}
      <Toast msg={toastMsg} onClose={()=>setToastMsg("")}/>
      <div style={{position:"sticky",top:0,zIndex:100,background:S.bgCard,borderBottom:`1px solid ${S.border}`,padding:"10px 16px",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}><StaffLogo sz={32}/><div><div style={{fontSize:14,fontWeight:900,color:S.text,letterSpacing:1.5}}>STAFF</div><div style={{fontSize:14,fontWeight:900,color:S.accent,letterSpacing:1.5}}>ARENA</div></div></div>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <div style={{textAlign:"right"}}><div style={{color:S.text,fontWeight:700,fontSize:13}}>{cu.name}</div><div style={{color:S.muted,fontSize:11}}>{staffTitles[screen]}</div></div>
          <button onClick={()=>{setLoggedIn(null);setScreen("dashboard");}} style={{background:S.border,border:"none",borderRadius:7,padding:"4px 10px",color:S.muted,fontSize:12,cursor:"pointer",fontFamily:"inherit"}}>Exit</button>
        </div>
      </div>
      <div style={{marginLeft:isWide?188:0,padding:isWide?"20px 28px 40px":"14px 14px 0"}}>
        {screen==="myagents"&&<StaffMyAgents user={cu} allUsers={users} allStaff={allStaff}/>}
        {screen==="myactivities"&&<StaffMyActivities user={cu} allUsers={users} allStaff={allStaff}/>}
        {screen==="coachrank"&&<CoachUsageBoard allUsers={users} myCoachId={cu?.role==="team_coach"?(cu.gameId||cu.game_id||cu.username):null} dark/>}
        {screen==="agentkudos"&&<StaffAgentKudos cu={cu} allUsers={users} toast={toast} reloadUsers={reloadUsers}/>}
        {screen==="dashboard"&&((isYurito||isSAorManager)?<OperationsDashboard user={loggedIn}/>:<StaffDashboard user={cu} allStaff={allStaff} metrics={staffMetrics} points={staffPoints} badges={staffBadges} kudos={staffKudos} bulletin={bulletin}/>)}
        {screen==="leaderboard"&&<StaffLeaderboard user={cu} allStaff={allStaff}/>}
        {screen==="kudos"&&(isYurito?<YuritoKudos cu={cu} allUsers={users} allStaff={allStaff} toast={toast} reloadUsers={reloadUsers}/>:<StaffKudos user={cu} allStaff={allStaff} kudos={[...staffKudos,...pendingKudos.filter(pk=>!staffKudos.find(sk=>sk.id===pk.id))]} isManager={isManager} allAgents={users}
          onSendKudo={async d=>{try{const kudo={...d,status:isSA?"approved":"pending"};await staffDb.createKudo(kudo);if(isSA&&d.kudo_type==="gold"){await sbFetch(`staff_profiles?id=eq.${d.recipient_id}`,{method:"PATCH",prefer:"return=representation",body:JSON.stringify({coins:(allStaff.find(s=>s.id===d.recipient_id)?.coins||0)+5})});}else if(isSA){await sbFetch(`staff_profiles?id=eq.${d.recipient_id}`,{method:"PATCH",prefer:"return=representation",body:JSON.stringify({coins:(allStaff.find(s=>s.id===d.recipient_id)?.coins||0)+1})});}const k=await staffDb.getKudos(cu.id);setStaffKudos(k||[]);toast("Kudo sent!");}catch(e){toast("Error: "+e.message);}}}
          onApproveKudo={async(id,approved)=>{try{await staffDb.updateKudo(id,{status:approved?"approved":"rejected",approved_by:cu.id,approved_at:new Date().toISOString()});if(approved){const kudo=pendingKudos.find(k=>k.id===id);if(kudo?.recipient_id){const profRes=await sbFetch(`staff_profiles?id=eq.${kudo.recipient_id}&select=coins`).catch(()=>[]);const current=profRes?.[0]?.coins||0;await sbFetch(`staff_profiles?id=eq.${kudo.recipient_id}`,{method:"PATCH",body:JSON.stringify({coins:current+(kudo.points_awarded||1)})});}}const allPending=await staffDb.getAllPendingKudos();setPendingKudos(allPending||[]);const k=await staffDb.getKudos(cu.id);setStaffKudos(k||[]);toast(approved?"Approved! Coins updated":"Rejected");}catch(e){toast("Error: "+e.message);}}}
        />)}
        {screen==="innovation"&&<StaffInnovation user={cu} innovations={staffInnovations} isSuperAdmin={cu?.role==="superadmin"}
          onSubmit={async d=>{try{await staffDb.createInnovation(d);const canReviewAll=cu.role==="manager"||cu.role==="training_manager"||cu.role==="superadmin";const i=await(canReviewAll?staffDb.getAllInnovations():staffDb.getInnovations(cu.id));setStaffInnovations(i||[]);toast("Submitted!");}catch(e){toast("Error");}}}
          onApprove={async(id,approved,notes)=>{try{await staffDb.updateInnovation(id,{status:approved?"approved":"rejected",reviewed_by:cu.id,review_notes:notes,reviewed_at:new Date().toISOString()});const canReviewAll=cu.role==="manager"||cu.role==="training_manager"||cu.role==="superadmin";const i=await(canReviewAll?staffDb.getAllInnovations():staffDb.getInnovations(cu.id));setStaffInnovations(i||[]);toast(approved?"Approved!":"Rejected");}catch(e){toast("Error");}}}
        />}
        {screen==="sessions"&&<CoachingSessions user={cu} staffProfile={allStaff.find(s=>s.id===cu?.id)||cu}/>}
        {screen==="staffnotifs"&&<StaffNotifs user={cu} notifs={staffNotifs} allStaff={allStaff} onRefresh={()=>loadStaffNotifs(cu.id)}/>}
        {screen==="activities"&&<StaffActivitiesPanel user={cu}/>}
        {screen==="store"&&<StaffStore user={cu} staffProfile={allStaff.find(s=>s.id===cu?.id)||{...cu,gameId:cu?.gameId||cu?.game_id||cu?.username}} onCoinsUpdate={(coins)=>{setLoggedIn({...cu,coins});}}/>}
        {screen==="profile"&&<StaffProfile user={cu} onUpdate={u=>{setLoggedIn(u);}} toast={toast}/>}
        {screen==="report"&&(cu?.role==="superadmin"||cu?.role==="manager"||cu?.role==="training_manager")&&<StaffPointsReport user={cu}/>}
        {screen==="admin"&&(cu?.role==="superadmin"||cu?.role==="manager"||cu?.role==="training_manager")&&<StaffAdminPanel cu={cu} allStaff={allStaff} toast={toast} reloadStaff={reloadStaff}/>}
      </div>
      {isWide?(
        <div style={{position:"fixed",top:60,left:0,bottom:0,width:188,zIndex:50,background:S.bgCard,borderRight:`1px solid ${S.border}`,display:"flex",flexDirection:"column",padding:"12px 8px",overflowY:"auto",gap:2}}>
          {staffNav.map(item=>{const active=screen===item.id;const staffUnread=item.id==="staffnotifs"?(staffNotifs||[]).filter(n=>!n.is_read&&n.recipient_id===cu?.id).length:0;return(<button key={item.id} onClick={()=>setScreen(item.id)} style={{position:"relative",display:"flex",flexDirection:"row",alignItems:"center",gap:10,background:active?`${S.accent}18`:"none",border:"none",borderRadius:10,cursor:"pointer",padding:"10px 12px",width:"100%",transition:"background 0.15s",fontFamily:"inherit"}}>
            {staffUnread>0&&<div style={{position:"absolute",top:6,right:8,width:16,height:16,borderRadius:"50%",background:"#ef4444",color:"#fff",fontSize:9,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center"}}>{staffUnread}</div>}
            {active&&<div style={{position:"absolute",left:0,top:"50%",transform:"translateY(-50%)",width:3,height:22,borderRadius:2,background:S.accent}}/>}
            <span style={{fontSize:18}}>{item.icon}</span>
            <span style={{fontSize:13,fontWeight:700,color:active?S.accent:S.muted,whiteSpace:"nowrap"}}>{item.label}</span>
          </button>);})}
        </div>
      ):(
        <div style={{position:"fixed",bottom:0,left:0,right:0,zIndex:100,background:S.bgCard,borderTop:`1px solid ${S.border}`,display:"flex",padding:"6px 0 10px",overflowX:"auto"}}>
          {staffNav.map(item=>{const active=screen===item.id;const staffUnread=item.id==="staffnotifs"?(staffNotifs||[]).filter(n=>!n.is_read&&n.recipient_id===cu?.id).length:0;return(<button key={item.id} onClick={()=>setScreen(item.id)} style={{flex:"0 0 auto",minWidth:58,display:"flex",flexDirection:"column",alignItems:"center",gap:2,background:"none",border:"none",cursor:"pointer",padding:"5px 8px",position:"relative"}}>{staffUnread>0&&<div style={{position:"absolute",top:0,right:8,width:16,height:16,borderRadius:"50%",background:"#ef4444",color:"#fff",fontSize:9,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center"}}>{staffUnread}</div>}<div style={{fontSize:17,filter:active?"none":"grayscale(60%)",transform:active?"scale(1.1)":"scale(1)",transition:"all 0.18s"}}>{item.icon}</div><div style={{fontSize:9,fontWeight:700,color:active?S.accent:S.muted,whiteSpace:"nowrap"}}>{item.label}</div>{active&&<div style={{width:16,height:3,borderRadius:2,background:S.accent}}/>}</button>);})}
        </div>
      )}
    </>;
  }

  // ── AGENTS APP ──
  const userNav=[{id:"dashboard",icon:"🏠",label:"Inicio"},{id:"riddle",icon:"🧠",label:"Riddle"},{id:"task",icon:"📋",label:"Task"},{id:"leaderboard",icon:"🏆",label:"Ranking"},{id:"rewards",icon:"🎁",label:"Tienda"},{id:"activities",icon:"🎉",label:"Actividades"},{id:"referrals",icon:"🤝",label:"Referidos"},{id:"info",icon:"📖",label:"Como"},{id:"notifs",icon:"🔔",label:"Avisos",badge:unread},{id:"profile",icon:"🎨",label:"Perfil"}];
  const adminNav=[{id:"dashboard",icon:"📊",label:"Inicio"},{id:"admin",icon:"⚙️",label:"Admin"},{id:"leaderboard",icon:"🏆",label:"Ranking"},{id:"rewards",icon:"🎁",label:"Tienda"},{id:"activities",icon:"🎉",label:"Actividades"},{id:"info",icon:"📖",label:"Como"},{id:"notifs",icon:"🔔",label:"Avisos",badge:unread},{id:"profile",icon:"🎨",label:"Perfil"}];
  const saNav=[{id:"dashboard",icon:"📊",label:"Inicio"},{id:"admin",icon:"⚙️",label:"Admin"},{id:"riddle",icon:"🧠",label:"Riddle"},{id:"task",icon:"📋",label:"Task"},{id:"leaderboard",icon:"🏆",label:"Ranking"},{id:"rewards",icon:"🎁",label:"Tienda"},{id:"activities",icon:"🎉",label:"Actividades"},{id:"report",icon:"📈",label:"Reporte"},{id:"info",icon:"📖",label:"Como"},{id:"notifs",icon:"🔔",label:"Avisos",badge:unread},{id:"profile",icon:"🎨",label:"Perfil"}];
  const nav=isSA?saNav:isAdmin?adminNav:userNav;
  const titles={dashboard:"Dashboard",riddle:"Riddle",task:"Task",leaderboard:"Leaderboard",rewards:"Tienda",activities:"Actividades",info:"Como Funciona",notifs:"Notificaciones",profile:"Perfil",admin:"Panel Admin",referrals:"Referidos",report:"Reporte General"};

  return<>
    <style>{`*{box-sizing:border-box;margin:0;padding:0}body{font-family:"Segoe UI",system-ui,sans-serif;background:${C.bg}}input,select,textarea{font-family:inherit}::-webkit-scrollbar{width:3px;height:3px}::-webkit-scrollbar-thumb{background:${C.border};border-radius:4px}@keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}@keyframes slideDown{from{opacity:0;transform:translateX(-50%) translateY(-8px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}`}</style>
    {cu?.needsPwChange&&<TempPwModal user={cu} onSave={async pw=>{await db.updateUser(cu.id,{password_hash:pw,needs_pw_change:false,temp_pw:null});syncUser({...cu,needsPwChange:false,tempPw:null});toast("Contrasena actualizada!");}}/>}
    <Toast msg={toastMsg} onClose={()=>setToastMsg("")}/>
    <div style={{position:"sticky",top:0,zIndex:100,background:C.card,borderBottom:`1.5px solid ${C.border}`,padding:"10px 16px",display:"flex",alignItems:"center",justifyContent:"space-between",boxShadow:`0 2px 10px ${C.blue}12`}}>
      <div style={{display:"flex",alignItems:"center",gap:10}}><Logo sz={34}/><div><div style={{fontFamily:"Georgia,serif",fontSize:15,fontWeight:900,color:C.blue,letterSpacing:1.5,lineHeight:1}}>PERFORMANCE</div><div style={{fontFamily:"Georgia,serif",fontSize:15,fontWeight:900,color:C.red,letterSpacing:1.5,lineHeight:1}}>ARENA</div></div></div>
      <div style={{display:"flex",alignItems:"center",gap:8}}>
        <Av av={cu?.avatar} sz={34} shop={shop}/>
        <button onClick={()=>{setLoggedIn(null);setScreen("dashboard");}} style={{background:C.bg,border:`1px solid ${C.border}`,borderRadius:7,padding:"4px 10px",color:C.muted,fontSize:12,cursor:"pointer",fontFamily:"inherit"}}>Salir</button>
      </div>
    </div>
    <div style={{marginLeft:isWide?188:0,padding:isWide?"20px 28px 40px":"14px 14px 0",animation:"fadeIn 0.25s ease"}}>
      {screen==="dashboard"&&<Dashboard user={cu} allUsers={users} notifs={notifs} {...scoreProps} isSA={isSA} availableWeeks={availableWeeks} selectedWeek={selectedWeek} lastEvaluatedWeek={lastEvaluatedWeek} onWeekChange={setSelectedWeek} bulletin={bulletin} onOpenActivities={()=>setScreen("activities")}/>}
      {screen==="riddle"&&<RiddleTask gameId={cu.game_id||cu.username||""} isAdmin={isAdmin} defaultTab="riddle" coinSettings={coinSettings}/>}
      {screen==="task"&&<RiddleTask gameId={cu.game_id||cu.username||""} isAdmin={isAdmin} defaultTab="task" coinSettings={coinSettings}/>}
      {screen==="activities"&&<Activities gameId={cu.game_id||cu.username||""} isAdmin={isAdmin}/>}
      {screen==="leaderboard"&&<Leaderboard user={cu} allUsers={users} shop={shop} coinSettings={coinSettings} lastEvaluatedWeek={lastEvaluatedWeek}/>}
      {screen==="rewards"&&<Rewards user={cu} prizes={prizes} {...scoreProps} weeklyMetrics={agentWeeklyMetrics} onRedeem={async p=>{
        const sc=calcScoreCoins(agentWeeklyMetrics,agentRiddleAnswers,agentTaskSubmissions,cu.kudos,cu.gold_kudos,cu.referrals,coinSettings,agentActivityRegistrations);
        const earned=sc.coins;
        const cost=p.points_cost||p.pts||0;
        // Categoría: se abre con coins GANADOS en el trimestre (no con el saldo)
        const cat=Math.min(3,Math.max(1,p.min_level||p.minLevel||1));
        if(unlockedCategory(earned)<cat){toast(`La Categoría ${cat} se abre con ${CATEGORY_GATES[cat]} coins ganados. Llevas ${earned}.`);return;}
        // Datos frescos de la base: canjes de la temporada, canjes extra y saldo
        const [myReds,seasonStart,unlocks]=await Promise.all([db.getMyRedemptions(cu.id).catch(()=>[]),db.getSeasonStart(),db.getMyUnlocks(cu.game_id||cu.username||"")]);
        const seasonReds=inSeason(myReds||[],seasonStart);
        const limit=MAX_REDEMPTIONS+extraRedemptions(unlocks||[],seasonStart);
        if(usedRedemptions(seasonReds)>=limit){toast(`Ya usaste tus ${limit} canjes del trimestre. Pide a un admin que te desbloquee más.`);return;}
        const currentCoins=Math.max(0,earned-spentCoins(seasonReds));
        if(currentCoins<cost){toast(`Necesitas ${cost} 🪙, tienes ${currentCoins}`);return;}
        // Reclamar la pieza ANTES de crear el canje: si alguien se la llevó primero, no se cobra nada
        const claim=await claimStock(p.id).catch(()=>({ok:false,error:true}));
        if(!claim.ok){
          toast(claim.soldOut?"¡Se agotó! Alguien lo canjeó antes que tú.":"No se pudo canjear, intenta de nuevo.");
          db.getPrizes().then(u=>setPrizes(u||[])).catch(()=>{});
          return;
        }
        try{
          const base={user_id:cu.id,reward_id:p.id,points_spent:cost,reward_name:p.name||"Premio",status:"pending",redeemed_at:new Date().toISOString()};
          // game_id y categoría quedan en el canje para el historial (si el SQL aún no corrió, se guarda sin ellos)
          try{await db.createRedemption({...base,game_id:cu.game_id||cu.username||null,category:cat});}
          catch(e1){await db.createRedemption(base);}
          const updated=await db.getPrizes();setPrizes(updated||[]);
          toast(`${p.name} canjeado! -${cost} 🪙`);
        }catch(e){
          await releaseStock(p.id);
          toast("Error al canjear: "+(e?.message||"ver consola"));
        }
      }}/>}
      {screen==="referrals"&&<ReferralsPanel isAdmin={false} currentUser={{game_id:cu.game_id||cu.username||"",username:cu.username||cu.name||""}}/>}
      {screen==="report"&&isSA&&<GeneralReport/>}
      {screen==="info"&&<Info/>}
      {screen==="notifs"&&<Notifs user={cu} notifs={notifs} onMarkRead={markNotifRead} onMarkAll={markAllRead} onRefresh={()=>loadNotifs(cu.id)}/>}
      {screen==="profile"&&<Profile user={cu} onUpdate={syncUser} toast={toast} shop={shop} {...scoreProps}/>}
      {screen==="admin"&&<AdminPanel cu={cu} allUsers={users} setAllUsers={setUsers} prizes={prizes} setPrizes={setPrizes} shop={shop} notifs={notifs} setNotifs={setNotifs} toast={toast} reloadUsers={reloadUsers} riddleCount={monthRiddleCount} taskCount={monthTaskCount} bulletin={bulletin} setBulletin={setBulletin} allStaff={allStaff} coinSettings={coinSettings} onSaveCoinSettings={async(s)=>{try{await Promise.all([sbFetch("app_config?on_conflict=key",{method:"POST",prefer:"resolution=merge-duplicates,return=minimal",body:JSON.stringify({key:"riddle_coins",value:String(s.riddle_coins)})}),sbFetch("app_config?on_conflict=key",{method:"POST",prefer:"resolution=merge-duplicates,return=minimal",body:JSON.stringify({key:"task_coins",value:String(s.task_coins)})})]);setCoinSettings(s);toast("Configuración guardada ✓");}catch(e){console.error("[CoinSettings] save error:",e?.message||e);toast("Error: "+(e?.message||"ver consola para detalles"));}}}/>}
    </div>
    {isWide?(
      <div style={{position:"fixed",top:60,left:0,bottom:0,width:188,zIndex:50,background:C.card,borderRight:`1.5px solid ${C.border}`,display:"flex",flexDirection:"column",padding:"12px 8px",overflowY:"auto",gap:2}}>
        {nav.map(item=>{const active=screen===item.id;return(<button key={item.id} onClick={()=>setScreen(item.id)} style={{position:"relative",display:"flex",flexDirection:"row",alignItems:"center",gap:10,background:active?`${C.blue}12`:"none",border:"none",borderRadius:10,cursor:"pointer",padding:"10px 12px",width:"100%",transition:"background 0.15s",fontFamily:"inherit"}}>
          {item.badge>0&&<div style={{position:"absolute",top:6,right:8,width:16,height:16,borderRadius:"50%",background:C.red,color:"#fff",fontSize:9,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center"}}>{item.badge}</div>}
          {active&&<div style={{position:"absolute",left:0,top:"50%",transform:"translateY(-50%)",width:3,height:22,borderRadius:2,background:C.blue}}/>}
          <span style={{fontSize:18}}>{item.icon}</span>
          <span style={{fontSize:13,fontWeight:700,color:active?C.blue:C.muted,whiteSpace:"nowrap"}}>{item.label}</span>
        </button>);})}
      </div>
    ):(
      <div style={{position:"fixed",bottom:0,left:0,right:0,zIndex:100,background:C.card,borderTop:`1.5px solid ${C.border}`,display:"flex",padding:"6px 0 10px",boxShadow:`0 -2px 10px ${C.blue}10`,overflowX:"auto"}}>
        {nav.map(item=>{const active=screen===item.id;return(<button key={item.id} onClick={()=>setScreen(item.id)} style={{flex:"0 0 auto",minWidth:58,display:"flex",flexDirection:"column",alignItems:"center",gap:2,background:"none",border:"none",cursor:"pointer",padding:"5px 8px",position:"relative"}}>{item.badge>0&&<div style={{position:"absolute",top:0,right:8,width:16,height:16,borderRadius:"50%",background:C.red,color:"#fff",fontSize:9,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center"}}>{item.badge}</div>}<div style={{fontSize:17,filter:active?"none":"grayscale(55%)",transform:active?"scale(1.1)":"scale(1)",transition:"all 0.18s"}}>{item.icon}</div><div style={{fontSize:9,fontWeight:700,color:active?C.blue:C.muted,transition:"color 0.18s",whiteSpace:"nowrap"}}>{item.label}</div>{active&&<div style={{width:16,height:3,borderRadius:2,background:C.blue}}/>}</button>);})}
      </div>
    )}
  </>;
}
