/* BÓNG CHUYỀN HƠI AGRIBANK VĨNH PHÚC – Prototype local / Supabase Edge Function
 * Camera yêu cầu HTTPS/localhost và Internet để tải mô hình face-api.js.
 * Xác thực sinh trắc học trình duyệt không chứng minh người thật; chỉ thử nghiệm.
 */
(()=>{'use strict';
const LAT=21.302615,LON=105.624499,RADIUS=100,MAX_ACCURACY=50,THRESHOLD=0.50;
const TZ='Asia/Ho_Chi_Minh',K='vp_volleyball_attendance_v1';
const FACES=['Giang','Hường Hà','Tĩnh','Hào','Hảo','Đào','Phượng','Hoà','Hiền','Linh','Bình','Dũng','Hà khoai','Thắng','Hùng'];
const ICONS=['🌷','🦋','🐯','⚡','🌻','🍑','🦊','🌺','🦄','🍀','🐼','🦁','🥔','🏆','🦅'];
const $=s=>document.querySelector(s), esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const money=n=>Number(n||0).toLocaleString('vi-VN')+'đ';
const digits=n=>Number(n).toLocaleString('vi-VN');
const uid=()=>crypto.randomUUID?crypto.randomUUID():'id_'+Date.now()+'_'+Math.random().toString(36).slice(2);
const isoLocal=(date=new Date())=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).filter(t=>t.type!=='literal').map(t=>[t.type,t.value]));return `${p.year}-${p.month}-${p.day}`};
const localHHMM=(date=new Date())=>new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);
const today=()=>isoLocal();const dateText=d=>d?d.split('-').reverse().join('/'):'';
const safeInt=(x,d=0)=>Number.isFinite(+x)?Math.round(+x):d;
const startMonth=()=>today().slice(0,7);const fmtDateObj=d=>new Date(d+'T12:00:00+07:00');
const nextDay=(date,offset=1)=>{const dt=fmtDateObj(date);dt.setUTCDate(dt.getUTCDate()+offset);return dt.toISOString().slice(0,10)};
const dayOfWeek=d=>fmtDateObj(d).getUTCDay();
const distance=(a,b,c,d)=>{const rad=Math.PI/180,da=(c-a)*rad,db=(d-b)*rad,t=Math.sin(da/2)**2+Math.cos(a*rad)*Math.cos(c*rad)*Math.sin(db/2)**2;return 6371000*2*Math.atan2(Math.sqrt(t),Math.sqrt(1-t))};
const SEED_DATE=today();
function initial(){return {members:FACES.map((name,i)=>({id:'m_'+(i+1),name,icon:ICONS[i],active:true,joined:SEED_DATE,photo:'',descriptor:null})),punches:[],overrides:[],rules:[{id:'r_absence',name:'Vắng buổi tập',kind:'absence',amount:100000,active:true},{id:'r_late',name:'Đi muộn',kind:'late',amount:0,active:true}],penalties:[],settings:{weekdays:[],start:'17:30',late:'17:45',end:'20:00',extraDates:[],skipDates:[],fineHistory:[{from:SEED_DATE,absence:100000,late:0}],lat:LAT,lon:LON,radius:RADIUS},admin:null,audit:[]}}
function store(v){
 try{localStorage.setItem(K,JSON.stringify(v));return true}
 catch(e){throw Error('Không thể lưu thay đổi vào bộ nhớ thiết bị (có thể bộ nhớ đã đầy hoặc trình duyệt chặn lưu trữ). Hãy sao lưu dữ liệu, kiểm tra dung lượng và thử lại. Không có thay đổi nào được xác nhận lưu.')}
}
let db;try{db=JSON.parse(localStorage.getItem(K)||'null')||initial();}catch{db=initial()}
if(!Array.isArray(db.members)||!db.settings){db=initial();store(db)}
const CFG=window.TAP_APP_CONFIG||{};
const CLOUD=!!(CFG.SUPABASE_URL&&CFG.SUPABASE_ANON_KEY&&!/DAN_|YOUR_|TEN-|^\s*$/.test(CFG.SUPABASE_ANON_KEY));
let adminSession=false,sessionToken=sessionStorage.getItem('tap_admin_token')||'',meEmail='',tab='members',page='home';
let publicData={members:db.members.map(m=>({id:m.id,name:m.name,icon:m.icon,active:m.active})),settings:db.settings};
let reportScope='month',reportMonth=startMonth(),reportYear=Number(today().slice(0,4)),reportWeek=today(),reportData=null,expandedMember=null;
let reportTapCount=0,lastReportTap=0,adminTapLockUntil=0,currentStream=null,modelPromise=null,reportImageUrl=null;
const MODAL=$('#modal');
function notify(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(t._timer);t._timer=setTimeout(()=>t.classList.remove('show'),4000)}
function save(){if(!CLOUD)store(db)}
function formStatus(form,message,type='info'){
 if(!form||!form.isConnected)return;
 let el=form.querySelector('.form-status');if(!el){el=document.createElement('div');el.className='form-status';el.setAttribute('role','status');el.setAttribute('aria-live','polite');form.append(el)}
 el.dataset.type=type;el.textContent=message;
}
function uploadStatus(form,message){formStatus(form,message,'info')}

const prettyError=e=>e instanceof Error?e.message:String(e);
function httpError(msg){throw Error(msg||'Không kết nối được máy chủ')}
async function cloudCall(action,payload={},auth=false){
 const base=CFG.SUPABASE_URL.replace(/\/$/,'');const headers={'content-type':'application/json','apikey':CFG.SUPABASE_ANON_KEY};
 if(auth){if(!sessionToken)throw Error('Cần đăng nhập quản trị');headers.Authorization='Bearer '+sessionToken}
 const res=await fetch(base+'/functions/v1/'+(CFG.FUNCTION_NAME||'tap-checkin'),{method:'POST',headers,body:JSON.stringify({action,...payload})});
 let data;try{data=await res.json()}catch{throw Error(`Máy chủ phản hồi không hợp lệ (${res.status})`)}
 if(!res.ok||!data.ok)throw Error(data.error||`Lỗi máy chủ ${res.status}`);return data;
}
async function loadPublic(){if(CLOUD){const res=await cloudCall('bootstrap');publicData=res.data||res;return;}publicData={members:db.members.filter(m=>m.active).map(({id,name,icon,active,joined})=>({id,name,icon,active,joined})),settings:db.settings}}
function headerTime(){const el=$('#clock');if(el)el.textContent=localHHMM()}
function setNav(view){page=view;$('#nav-home').classList.toggle('selected',view==='home');$('#nav-report').classList.toggle('selected',view==='report');}
function stat(label,value){return `<div class="stat"><strong>${esc(value)}</strong><span>${esc(label)}</span></div>`}
function empty(msg){return `<div class="empty">${esc(msg)}</div>`}
function renderHome(){setNav('home');const n=(publicData.members||[]).filter(m=>m.active);const hasSchedule=publicData.settings?.weekdays?.length||publicData.settings?.extraDates?.length;
$('#main').innerHTML=`<div class="eyebrow">Câu lạc bộ bóng chuyền hơi</div><h1 class="headline">Đi tập là vui 🏐</h1>
<p class="subline">Agribank Chi nhánh Vĩnh Phúc · Điểm danh bằng khuôn mặt, không cần tài khoản.</p>
<section class="hero"><span class="hero-kicker">📍 Điểm tập đã cố định</span><h2>Đúng mặt • Đúng sân</h2><p>Chỉ ghi nhận khi nhận đúng khuôn mặt và vị trí GPS cách điểm tập không quá <b>100 mét</b>.</p></section>
<section class="scan-card"><div class="scan-orbit"><div class="scan-center"><svg class="face-icon" viewBox="0 0 110 110" aria-hidden="true"><rect x="8" y="8" width="94" height="94" rx="26" stroke-dasharray="9 8"/><path d="M37 43q7-7 14 0M64 43q7-7 14 0M55 46v13l-6 3M39 75q16 13 32 0"/><path d="M18 30V19h12M80 19h11v11M18 80v11h12M80 91h11V80"/></svg></div></div><h2 class="scan-title">Điểm danh khuôn mặt</h2><p class="scan-desc">Đưa mặt vào khung camera trước. Hệ thống sẽ đối chiếu ảnh đã đăng ký và kiểm tra GPS tại sân tập.</p><button class="primary wide" data-action="scan">📷 BẬT CAMERA & ĐIỂM DANH</button></section>
<div class="chip-row"><span class="chip">📍 21.302615, 105.624499</span><span class="chip">🎯 Bán kính 100 m</span></div>
<div class="section-head"><h3>Thành viên đội bóng</h3><span class="tiny">${n.length} người</span></div>
<div class="members-scroll">${n.map(m=>`<div class="person-pill"><div class="avatar-emoji">${esc(m.icon||'🏐')}</div><small>${esc(m.name)}</small></div>`).join('')}</div>
${CLOUD?'':`<div class="notice">🧪 <b>Bản thử trên trình duyệt.</b> Dữ liệu chỉ lưu ở thiết bị này. Để mọi điện thoại cùng điểm danh và xem chung báo cáo cần triển khai phần Supabase trong gói đầy đủ.</div>`}
${!hasSchedule?'<div class="warn-banner">⚠️ Quản trị chưa thiết lập ngày tập. Sẽ chưa phát sinh ngày vắng hoặc tiền phạt tự động.</div>':''}
<div class="footer-note">Chạm <b>Báo cáo</b> để xem tổng hợp thành viên, ngày vắng và tiền phải đóng.</div>`;
}
function periodRange(scope,month,year,week){let start,end;if(scope==='week'){const d=dayOfWeek(week);start=nextDay(week,-((d+6)%7));end=nextDay(start,6)}else if(scope==='month'){start=month+'-01';end=nextDay(new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),0,12).toISOString().slice(0,10),0)}else if(scope==='year'){start=year+'-01-01';end=year+'-12-31'}else{start=db.members.map(m=>m.joined).filter(Boolean).sort()[0]||today();end=today()}return {start,end}}
function applicableDays(s,range,cutoff){let cur=range.start;const max=range.end<today()?range.end:today();const out=[];let count=0;while(cur<=max&&count<4500){const isScheduled=(s.weekdays||[]).includes(dayOfWeek(cur))||(s.extraDates||[]).includes(cur);const excluded=(s.skipDates||[]).includes(cur);const closed=cur<today()||(cur===today()&&localHHMM()>=s.end);if(isScheduled&&!excluded&&closed)out.push(cur);cur=nextDay(cur,1);count++}return out}
function localReport(){const range=periodRange(reportScope,reportMonth,reportYear,reportWeek);const days=applicableDays(db.settings,range);const absence=db.rules.find(r=>r.kind==='absence'&&r.active)?.amount||0;const late=db.rules.find(r=>r.kind==='late'&&r.active)?.amount||0;
const members=db.members.filter(m=>m.active||days.some(d=>d>=m.joined)).map(m=>{const detail=[];let present=0,absent=0,lateCount=0,excused=0,total=0;
for(const date of days){if(date<(m.joined||'9999-12-31'))continue;const p=db.punches.find(p=>p.memberId===m.id&&p.date===date);const ov=db.overrides.find(v=>v.memberId===m.id&&v.date===date);let status=ov?.status|| (p?'present':'absent');const isLate=(!ov&&p?.late)||false;const rates=(db.settings.fineHistory||[]).filter(h=>h.from<=date).sort((a,b)=>a.from.localeCompare(b.from)).at(-1);let fine=(status==='absent'?(rates?.absence??absence):status==='present'&&isLate?(rates?.late??late):0);const extras=db.penalties.filter(v=>v.memberId===m.id&&v.date===date);fine+=extras.reduce((a,b)=>a+Number(b.amount||0),0);
if(status==='present'){present++;if(isLate)lateCount++}else if(status==='excused')excused++;else absent++;total+=fine;detail.push({date,status,late:!!isLate,fine,overridden:!!ov,extras:extras.map(x=>x.reason)})}
return {id:m.id,name:m.name,icon:m.icon,present,absent,late:lateCount,excused,total,detail}});
return {range,days:days.length,members,settings:db.settings}}
async function updateReport(){try{reportData=CLOUD?(await cloudCall('report',{scope:reportScope,month:reportMonth,year:reportYear,week:reportWeek})).data:localReport();renderReport();}catch(e){notify(prettyError(e));$('#main').innerHTML=`<div class="panel">${empty('Không lấy được báo cáo: '+prettyError(e))}</div>`}}
function renderReport(){setNav('report');const r=reportData;if(!r)return;
const tot=r.members.reduce((a,m)=>a+Number(m.total||0),0),abs=r.members.reduce((a,m)=>a+Number(m.absent||0),0);
const absentMembers=r.members.filter(m=>Number(m.absent||0)>0).sort((a,b)=>b.absent-a.absent||b.total-a.total||a.name.localeCompare(b.name,'vi'));
const monthInput=reportScope==='month'?`<label class="field">Chọn tháng<input type="month" id="report-month" value="${esc(reportMonth)}"></label>`:'';
const yearInput=reportScope==='year'?`<label class="field">Chọn năm<input type="number" min="2020" max="2100" id="report-year" value="${reportYear}"></label>`:'';
const weekInput=reportScope==='week'?`<label class="field">Chọn ngày trong tuần<input type="date" id="report-week" value="${esc(reportWeek)}"></label>`:'';
$('#main').innerHTML=`<div class="eyebrow">Báo cáo công khai · Không cần đăng nhập</div><h1 class="headline">Báo cáo tập luyện 🏐</h1><p class="subline">Tổng hợp thành viên vắng, buổi tập và số tiền phải đóng.</p>
<div class="seg-row">${[['week','Tuần'],['month','Tháng'],['year','Năm'],['all','Toàn bộ']].map(([v,t])=>`<button data-action="scope" data-value="${v}" class="${v===reportScope?'active':''}">${t}</button>`).join('')}</div>
${monthInput}${yearInput}${weekInput}<div class="grid3" style="margin:12px 0">${stat('Buổi đã kết thúc',r.days)}${stat('Lượt vắng',abs)}${stat('Tổng phải đóng',money(tot))}</div>
<div class="panel"><div class="section-head" style="margin:0 0 8px;align-items:flex-start"><h3>📋 Tổng hợp người vắng</h3><button class="small-button" data-action="png">📷 Xuất ảnh PNG</button></div>
<p class="form-note">${absentMembers.length} thành viên có buổi vắng trong kỳ từ ${dateText(r.range.start)} đến ${dateText(r.range.end)}. Mức phạt tùy theo quy định và lịch tập.</p>
${absentMembers.length?absentMembers.map(m=>`<div class="list-row"><div class="avatar-emoji">${esc(m.icon||'🏐')}</div><div class="list-grow"><b>${esc(m.name)}</b><small>Vắng <strong>${Number(m.absent||0)} buổi</strong>${m.late?` · Muộn ${Number(m.late)} lần`:''}</small></div><div class="money">${money(m.total)}</div></div>`).join(''):'<div class="empty">✅ Không có thành viên nào vắng trong kỳ đã chọn.</div>'}
<div class="actions" style="margin-top:12px"><button class="primary wide" data-action="png">📸 Xuất ảnh tổng hợp</button><button class="secondary wide" data-action="csv">⬇ Tải Excel (CSV)</button></div></div>
<div class="panel"><div class="section-head" style="margin:0 0 8px"><h3>Toàn bộ thành viên</h3><span class="tiny">${r.members.length} người</span></div>
${r.members.length?r.members.slice().sort((a,b)=>b.absent-a.absent||b.total-a.total||a.name.localeCompare(b.name,'vi')).map(m=>`<div class="list-row"><div class="avatar-emoji">${esc(m.icon||'🏐')}</div><div class="list-grow"><b>${esc(m.name)}</b><small>${m.absent} vắng · ${m.present} có mặt · ${m.late} đi muộn · ${m.excused} miễn</small></div><div><div class="money">${money(m.total)}</div><button class="linkish" data-action="detail" data-id="${esc(m.id)}">Chi tiết</button></div></div>${expandedMember===m.id?`<div class="detail-table">${m.detail.length?m.detail.map(x=>`<div class="detail-line"><span>${dateText(x.date)} ${x.overridden?'✎':''} <b>${x.status==='present'?'Có mặt':x.status==='excused'?'Có phép':'Vắng'}${x.late?' · Muộn':''}</b></span><strong>${money(x.fine)}</strong></div>`).join(''):empty('Không có buổi tập đã kết thúc trong kỳ.')}</div>`:''}`).join(''):empty('Chưa có dữ liệu báo cáo.')}
</div><div class="notice">Mức phạt vắng mặc định <b>100.000đ/buổi</b>, có thể thay đổi trong quản trị. Chỉ tính các ngày tập đã kết thúc theo lịch và từ ngày từng người tham gia. Báo cáo công khai chỉ gồm tên, số buổi và khoản phải đóng; không có ảnh hay dữ liệu khuôn mặt.</div>`}
function exportCsv(){if(!reportData)return;const rows=[['Họ tên','Số buổi có mặt','Số buổi vắng','Đi muộn','Miễn','Tổng phạt (VNĐ)'],...reportData.members.map(m=>[m.name,m.present,m.absent,m.late,m.excused,m.total]),[],['Họ tên','Ngày','Trạng thái','Đi muộn','Phạt (VNĐ)']];for(const m of reportData.members)for(const d of m.detail)rows.push([m.name,d.date,d.status,d.late?'Có':'Không',d.fine]);const csv='\ufeff'+rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download=`Bao_cao_bong_chuyen_${reportScope}_${today()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
// Xuất ảnh báo cáo PNG đầy đủ bằng Canvas thuần: không phụ thuộc Internet hay thư viện ngoài.
async function exportPng(){
 if(!reportData)throw Error('Chưa có dữ liệu báo cáo để xuất ảnh');
 const r=reportData,rows=r.members.slice().sort((a,b)=>b.absent-a.absent||b.total-a.total||a.name.localeCompare(b.name,'vi'));
 const absents=rows.filter(m=>Number(m.absent||0)>0),total=rows.reduce((a,m)=>a+Number(m.total||0),0),misses=rows.reduce((a,m)=>a+Number(m.absent||0),0);
 const W=1080,P=56,H1=46,H2=61,emptyH=54;
 const absentH=Math.max(emptyH,absents.length*H1),rowH=H2;
 const yAbsent=420,yAll=yAbsent+85+absentH+30,height=yAll+94+rows.length*rowH+170;
 if(height>16000)throw Error('Báo cáo quá dài để xuất một ảnh; hãy chọn phạm vi thời gian nhỏ hơn');
 const canvas=document.createElement('canvas');canvas.width=W;canvas.height=height;const c=canvas.getContext('2d');if(!c)throw Error('Không thể tạo ảnh trên trình duyệt này');
 const rect=(x,y,w,h,fill)=>{c.fillStyle=fill;c.fillRect(x,y,w,h)};
 const rounded=(x,y,w,h,r,fill)=>{c.fillStyle=fill;c.beginPath();c.roundRect(x,y,w,h,r);c.fill()};
 const text=(str,x,y,font,color='#36232f',align='left')=>{c.textAlign=align;c.textBaseline='middle';c.font=font;c.fillStyle=color;c.fillText(String(str),x,y)};
 const fmt=n=>Number(n||0).toLocaleString('vi-VN');
 rect(0,0,W,height,'#fffaf8');rounded(0,0,W,240,0,'#842d48');rect(0,227,W,13,'#d96c83');
 text('🏐  BÓNG CHUYỀN HƠI',P,63,'bold 37px Arial, sans-serif','#ffffff');
 text('AGRIBANK CHI NHÁNH VĨNH PHÚC',P,110,'bold 22px Arial, sans-serif','#ffe3e8');
 text('BÁO CÁO ĐIỂM DANH & ĐÓNG GÓP',P,167,'bold 31px Arial, sans-serif','#ffffff');
 const label={week:'Tuần',month:'Tháng',year:'Năm',all:'Toàn bộ'}[reportScope]||'Báo cáo';
 text(`${label}  •  ${dateText(r.range.start)} – ${dateText(r.range.end)}`,P,208,'21px Arial, sans-serif','#fff0f3');
 const cards=[['BUỔI TẬP',r.days],['LƯỢT VẮNG',misses],['TỔNG PHẢI ĐÓNG',fmt(total)+' đ']];
 cards.forEach((card,i)=>{const x=P+i*330;rounded(x,270,308,110,18,'#ffffff');c.strokeStyle='#eddbe0';c.lineWidth=2;c.strokeRect(x+1,271,306,108);text(card[0],x+20,299,'bold 18px Arial, sans-serif','#806471');text(card[1],x+20,345,'bold 32px Arial, sans-serif','#842d48')});
 text('I. DANH SÁCH THÀNH VIÊN VẮNG',P,yAbsent+4,'bold 25px Arial, sans-serif','#842d48');
 text(`${absents.length} người có buổi vắng trong kỳ`,W-P,yAbsent+4,'19px Arial, sans-serif','#846a75','right');
 let y=yAbsent+41;
 if(!absents.length){rounded(P,y,W-2*P,48,9,'#edf9f0');text('Không có thành viên vắng trong kỳ.',P+18,y+24,'20px Arial, sans-serif','#207950')}
 else absents.forEach((m,i)=>{rect(P,y+(i*H1),W-2*P,H1,i%2?'#fff4f5':'#ffffff');text(`${i+1}. ${m.icon||'🏐'} ${m.name}`,P+14,y+i*H1+23,'bold 20px Arial, sans-serif');text(`Vắng ${m.absent} buổi`,P+535,y+i*H1+23,'20px Arial, sans-serif','#7b5360');text(fmt(m.total)+' đ',W-P-14,y+i*H1+23,'bold 20px Arial, sans-serif','#842d48','right')});
 text('II. TỔNG HỢP TOÀN ĐỘI',P,yAll+5,'bold 25px Arial, sans-serif','#842d48');
 const tableY=yAll+43;rounded(P,tableY,W-2*P,46,8,'#f4e6ea');
 const cx=[P+14,P+460,P+610,P+767,W-P-12];
 text('THÀNH VIÊN',cx[0],tableY+23,'bold 18px Arial, sans-serif','#6b2039');
 text('CÓ MẶT',cx[1],tableY+23,'bold 17px Arial, sans-serif','#6b2039','right');
 text('VẮNG',cx[2],tableY+23,'bold 17px Arial, sans-serif','#6b2039','right');
 text('MUỘN',cx[3],tableY+23,'bold 17px Arial, sans-serif','#6b2039','right');
 text('TIỀN PHẠT',cx[4],tableY+23,'bold 17px Arial, sans-serif','#6b2039','right');
 const base=tableY+47;
 rows.forEach((m,i)=>{let ry=base+i*rowH;rect(P,ry,W-2*P,rowH,i%2?'#fff4f5':'#ffffff');text(`${m.icon||'🏐'}  ${m.name}`,cx[0],ry+rowH/2,'bold 22px Arial, sans-serif','#422d37');text(m.present,cx[1],ry+rowH/2,'21px Arial, sans-serif','#59444d','right');text(m.absent,cx[2],ry+rowH/2,'bold 22px Arial, sans-serif',m.absent?'#b82f55':'#59444d','right');text(m.late,cx[3],ry+rowH/2,'21px Arial, sans-serif','#59444d','right');text(fmt(m.total)+' đ',cx[4],ry+rowH/2,'bold 21px Arial, sans-serif','#842d48','right')});
 const fY=base+rows.length*rowH+25;rounded(P,fY,W-2*P,69,12,'#842d48');text('TỔNG PHẢI ĐÓNG',P+22,fY+35,'bold 24px Arial, sans-serif','#ffffff');text(fmt(total)+' đ',W-P-22,fY+35,'bold 30px Arial, sans-serif','#ffffff','right');
 text('Chỉ tính các buổi tập đã kết thúc theo lịch và các điều chỉnh đã duyệt.',P,fY+103,'18px Arial, sans-serif','#816975');
 text('Xuất ngày '+dateText(today())+' · Báo cáo công khai không chứa ảnh khuôn mặt.',P,fY+133,'18px Arial, sans-serif','#816975');
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Không xuất được ảnh PNG');
 if(reportImageUrl)URL.revokeObjectURL(reportImageUrl);reportImageUrl=URL.createObjectURL(blob);
 const filename=`Bao_cao_bong_chuyen_${reportScope}_${r.range.start}_${r.range.end}.png`;
 showModal('Ảnh báo cáo – có thể lưu về máy',`<div class="image-export"><img src="${reportImageUrl}" alt="Ảnh báo cáo tổng hợp toàn đội"/><a class="primary wide download-image" download="${filename}" href="${reportImageUrl}">⬇ Tải ảnh PNG</a><p class="form-note">Trên điện thoại, chọn “Tải ảnh PNG”; nếu máy không tự tải, hãy nhấn giữ vào ảnh để lưu.</p></div>`);
}
async function sha(text){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(x=>x.toString(16).padStart(2,'0')).join('')}
function renderLogin(){setNav('admin');$('#main').innerHTML=`<div class="eyebrow">Chỉ dành cho người quản lý</div><h1 class="headline">Quản trị đội bóng 🔐</h1><div class="panel"><h2 class="panel-title">${CLOUD?'Đăng nhập Supabase':db.admin?'Đăng nhập quản trị':'Tạo mật khẩu quản trị lần đầu'}</h2><form id="login-form" class="stack">${CLOUD?'<label class="field">Email<input name="email" required type="email" autocomplete="username"></label>':''}<label class="field">Mật khẩu<input name="password" required type="password" minlength="8" autocomplete="current-password"></label><button class="primary wide" type="submit">${!CLOUD&&!db.admin?'Thiết lập mật khẩu':'Đăng nhập'}</button></form></div><div class="notice">Người chơi không cần đăng nhập. Tài khoản này chỉ để cập nhật thành viên, ảnh, lịch tập, mức phạt và điều chỉnh công.</div><button class="ghost" data-action="home">← Quay về điểm danh</button>`}
async function doLogin(form){const fd=new FormData(form),password=String(fd.get('password')||'');if(password.length<8)throw Error('Mật khẩu phải có ít nhất 8 ký tự');if(CLOUD){const url=CFG.SUPABASE_URL.replace(/\/$/,'')+'/auth/v1/token?grant_type=password';const res=await fetch(url,{method:'POST',headers:{'content-type':'application/json','apikey':CFG.SUPABASE_ANON_KEY},body:JSON.stringify({email:String(fd.get('email')),password})});const d=await res.json();if(!res.ok)throw Error(d.error_description||d.msg||'Email hoặc mật khẩu không đúng');sessionToken=d.access_token;sessionStorage.setItem('tap_admin_token',sessionToken);meEmail=String(fd.get('email'));await cloudCall('admin_state',{},true);adminSession=true}else if(!db.admin){const salt=uid();db.admin={salt,hash:await sha(salt+password)};save();adminSession=true}else if((await sha(db.admin.salt+password))===db.admin.hash){adminSession=true}else{throw Error('Mật khẩu quản trị không đúng')}await loadAdminState();renderAdmin();notify('Đăng nhập quản trị thành công')}
async function loadAdminState(){if(CLOUD){const d=await cloudCall('admin_state',{},true);db.members=d.data.members;db.settings=d.data.settings;db.rules=d.data.rules;db.overrides=d.data.overrides;db.penalties=d.data.penalties;db.punches=d.data.punches||[]}else save()}
async function adminRequest(action,payload){if(CLOUD){const d=await cloudCall(action,payload,true);await loadAdminState();return d}return {ok:true}}
function renderAdmin(){if(!adminSession){renderLogin();return}setNav('admin');const tabs=[['members','Thành viên'],['schedule','Lịch tập'],['rules','Mức phạt'],['adjust','Sửa công'],['backup','Sao lưu']];$('#main').innerHTML=`<div class="admin-top"><div><div class="admin-label">TÀI KHOẢN QUẢN TRỊ</div><h1 class="headline" style="font-size:24px;margin:5px 0">Điều hành đội bóng</h1></div><button class="small-button" data-action="logout">Đăng xuất</button></div>
<div class="admin-tabs">${tabs.map(([v,t])=>`<button class="admin-tab ${v===tab?'active':''}" data-action="tab" data-value="${v}">${t}</button>`).join('')}</div><div id="admin-view">${adminTabContent()}</div>`}
function adminTabContent(){if(tab==='members')return adminMembers();if(tab==='schedule')return adminSchedule();if(tab==='rules')return adminRules();if(tab==='adjust')return adminAdjust();return adminBackup()}
function adminMembers(){return `<div class="panel"><h2 class="panel-title">Thêm thành viên / đăng ký khuôn mặt</h2><form id="member-form" class="stack"><label class="field">Tên thành viên<input name="name" required maxlength="70" placeholder="Nhập họ tên"></label><div class="grid2"><label class="field">Biểu tượng<input name="icon" maxlength="8" value="🏐"></label><label class="field">Tham gia từ ngày<input type="date" name="joined" value="${today()}" required></label></div><label class="field">Ảnh chân dung (chỉ 1 khuôn mặt rõ nét)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/*" required></label><div class="photo-preview" aria-live="polite">Chưa chọn ảnh.</div><p class="form-note">Ảnh phải có khuôn mặt để lấy đặc trưng nhận diện. Chụp chính diện, đủ sáng. Cần Internet để tải mô hình nhận diện.</p><button class="primary wide" type="submit">＋ Thêm và đăng ký ảnh</button></form></div>
<div class="panel"><h2 class="panel-title">Danh sách ${db.members.length} thành viên</h2>${db.members.map(m=>`<div class="list-row"><div class="avatar-emoji">${m.photo?`<img class="thumb" src="${esc(m.photo)}" alt=""/>`:esc(m.icon)}</div><div class="list-grow"><b>${esc(m.name)} ${m.active?'':'(Ngừng)'}</b><small>Từ ${dateText(m.joined)} · ${m.descriptor?'✅ Đã đăng ký khuôn mặt':m.photo?'⚠ Đã lưu ảnh · chưa nhận diện':'Chưa có ảnh nhận diện'}</small></div><button class="small-button" data-action="edit-member" data-id="${esc(m.id)}">Sửa</button><button class="small-button" data-action="toggle-member" data-id="${esc(m.id)}">${m.active?'Ẩn':'Bật'}</button></div>`).join('')}</div>`}
function adminSchedule(){const s=db.settings;return `<div class="panel"><h2 class="panel-title">Lịch tập định kỳ</h2><p class="form-note">Chỉ những ngày được chọn và đã kết thúc buổi tập mới tính người vắng. Không tự phạt các ngày khác.</p><form id="schedule-form" class="stack"><div class="days-row">${[['1','T2'],['2','T3'],['3','T4'],['4','T5'],['5','T6'],['6','T7'],['0','CN']].map(([v,n])=>`<label class="toggle-day"><input type="checkbox" name="day" value="${v}" ${(s.weekdays||[]).includes(+v)?'checked':''}/>${n}</label>`).join('')}</div><div class="grid3"><label class="field">Bắt đầu<input type="time" name="start" value="${s.start}"></label><label class="field">Tính muộn từ<input type="time" name="late" value="${s.late}"></label><label class="field">Kết thúc<input type="time" name="end" value="${s.end}"></label></div><label class="field">Thêm ngày tập ngoài lịch (YYYY-MM-DD, cách nhau dấu phẩy)<textarea name="extraDates" placeholder="2026-12-12, 2026-12-20">${esc((s.extraDates||[]).join(', '))}</textarea></label><label class="field">Ngày không tập (hủy, nghỉ lễ, mưa... )<textarea name="skipDates" placeholder="2026-12-25">${esc((s.skipDates||[]).join(', '))}</textarea></label><div class="warn-banner">📍 Vị trí cố định: ${LAT}, ${LON} · Bán kính ${RADIUS} m. GPS phải chính xác không quá ${MAX_ACCURACY} m.</div><button class="primary wide" type="submit">Lưu lịch tập</button></form></div>`}
function adminRules(){return `<div class="panel"><h2 class="panel-title">Mức phạt thường xuyên</h2><form id="base-fines-form" class="stack"><label class="field">Vắng buổi (đồng)<input name="absence" type="number" min="0" max="10000000" step="1000" value="${db.rules.find(r=>r.kind==='absence')?.amount||0}"></label><label class="field">Đi muộn (đồng)<input name="late" type="number" min="0" max="10000000" step="1000" value="${db.rules.find(r=>r.kind==='late')?.amount||0}"></label><button class="primary wide" type="submit">Lưu mức phạt</button></form></div>
<div class="panel"><h2 class="panel-title">Quy định khác (có thể thêm / xóa)</h2>${db.rules.filter(r=>r.kind==='custom').map(r=>`<div class="list-row"><div class="list-grow"><b>${esc(r.name)}</b><small>${money(r.amount)} / lần</small></div><button class="small-button" data-action="delete-rule" data-id="${esc(r.id)}">Xóa</button></div>`).join('')||empty('Chưa có quy định khác.')}<form id="custom-rule-form" class="stack"><label class="field">Tên quy định<input name="name" required maxlength="120" placeholder="Ví dụ: Không mặc đồng phục"></label><label class="field">Số tiền (đồng)<input name="amount" type="number" required min="0" max="10000000" step="1000" value="20000"></label><button class="secondary wide" type="submit">＋ Thêm quy định</button></form></div>`}
function adminAdjust(){return `<div class="panel"><h2 class="panel-title">Điều chỉnh điểm danh (có lưu lịch sử)</h2><p class="form-note">Dùng khi thành viên quên chấm công, có phép hoặc cần ghi nhận vắng. Lượt quét mặt gốc không bị xóa.</p><form id="override-form" class="stack"><label class="field">Thành viên<select name="memberId" required>${db.members.map(m=>`<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></label><label class="field">Ngày tập<input type="date" name="date" max="${today()}" value="${today()}" required></label><label class="field">Trạng thái<select name="status"><option value="present">Có mặt (bổ sung thủ công)</option><option value="excused">Nghỉ có phép – không phạt</option><option value="absent">Vắng – tính phạt</option><option value="clear">Bỏ điều chỉnh (trở về dữ liệu gốc)</option></select></label><label class="field">Lý do điều chỉnh<textarea name="reason" required minlength="5" placeholder="Ví dụ: Có đi tập nhưng quên điểm danh"></textarea></label><button class="primary wide" type="submit">Lưu điều chỉnh & nhật ký</button></form></div>
<div class="panel"><h2 class="panel-title">Áp dụng mức phạt khác</h2><form id="extra-fine-form" class="stack"><label class="field">Thành viên<select name="memberId">${db.members.map(m=>`<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></label><label class="field">Ngày<input name="date" type="date" value="${today()}" required></label><label class="field">Quy định<select name="ruleId">${db.rules.filter(r=>r.kind==='custom').map(r=>`<option value="${esc(r.id)}">${esc(r.name)} (${money(r.amount)})</option>`).join('')}</select></label><label class="field">Lý do<input name="reason" required placeholder="Ghi rõ tình huống"></label><button class="secondary wide" type="submit" ${db.rules.some(r=>r.kind==='custom')?'':'disabled'}>Ghi nhận phạt khác</button></form></div>`}
function adminBackup(){return `<div class="panel"><h2 class="panel-title">Xuất dữ liệu & bảo vệ thông tin</h2><p class="form-note">Dữ liệu khuôn mặt và ảnh là thông tin nhạy cảm. Chỉ quản trị có quyền đăng nhập. Không đăng ảnh và file sao lưu lên GitHub công khai.</p>${CLOUD?`<div class="warn-banner">Đang sử dụng cơ sở dữ liệu Supabase. Sao lưu qua công cụ quản trị cơ sở dữ liệu, không xuất đặc trưng khuôn mặt ra trình duyệt công khai.</div>`:`<button class="primary wide" data-action="backup">⬇ Tải bản sao lưu JSON</button><label class="field">Khôi phục từ JSON<input id="restore-file" type="file" accept=".json,application/json"></label><button class="secondary wide" data-action="restore">Phục hồi bản sao lưu</button>`}<div class="divider"></div><button class="secondary wide" data-action="view-report">Xem báo cáo công khai</button></div>`}
async function loadFace(){if(modelPromise)return modelPromise;modelPromise=(async()=>{if(!window.faceapi){await new Promise((resolve,reject)=>{const sc=document.createElement('script');sc.src='https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/dist/face-api.min.js';sc.onload=resolve;sc.onerror=()=>reject(Error('Không tải được thư viện nhận diện. Hãy kết nối Internet.'));document.head.append(sc)})}const url='https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@master/weights';await Promise.all([faceapi.nets.tinyFaceDetector.loadFromUri(url),faceapi.nets.faceLandmark68Net.loadFromUri(url),faceapi.nets.faceRecognitionNet.loadFromUri(url)]);return true})().catch(e=>{modelPromise=null;throw e});return modelPromise}
async function descriptorOf(element){await loadFace();const d=await faceapi.detectSingleFace(element,new faceapi.TinyFaceDetectorOptions({inputSize:416,scoreThreshold:0.45})).withFaceLandmarks().withFaceDescriptor();if(!d)throw Error('Không tìm thấy khuôn mặt rõ nét. Vui lòng thử lại.');return Array.from(d.descriptor)}
async function photoFileToFace(file,form){
 if(!file||!file.size)throw Error('Hãy chọn một ảnh chân dung.');
 if(!String(file.type).startsWith('image/'))throw Error('Chỉ chấp nhận ảnh JPG, PNG hoặc WebP.');
 if(file.size>12*1024*1024)throw Error('Ảnh lớn hơn 12 MB; vui lòng giảm kích thước trước khi tải.');
 uploadStatus(form,'Đang đọc và nén ảnh để lưu…');
 const img=new Image(),url=URL.createObjectURL(file);
 try{
   await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('Không đọc được ảnh trên thiết bị này. Nếu là HEIC/HEIF của iPhone, hãy chuyển thành JPG hoặc PNG.'));img.src=url});
   if(!img.naturalWidth||!img.naturalHeight)throw Error('Ảnh không hợp lệ hoặc bị hỏng.');
   const cv=document.createElement('canvas'),max=750,scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
   cv.width=Math.max(1,Math.round(img.naturalWidth*scale));cv.height=Math.max(1,Math.round(img.naturalHeight*scale));
   cv.getContext('2d',{willReadFrequently:true}).drawImage(img,0,0,cv.width,cv.height);
   const thumb=document.createElement('canvas');thumb.width=thumb.height=160;
   const ctx=thumb.getContext('2d');const s=Math.max(160/cv.width,160/cv.height);
   ctx.drawImage(cv,(160-cv.width*s)/2,(160-cv.height*s)/2,cv.width*s,cv.height*s);
   let photo='';for(const q of [0.74,0.62,0.48,0.34]){photo=thumb.toDataURL('image/jpeg',q);if(photo.length<120000)break}
   if(!photo||photo.length>=180000)throw Error('Không thể nén ảnh để lưu. Hãy chọn ảnh nhỏ hơn.');
   uploadStatus(form,'Ảnh đã xử lý. Đang đăng ký khuôn mặt…');
   let descriptor=null,warning='';
   try{descriptor=await descriptorOf(cv)}catch(e){warning=prettyError(e);console.warn('Chưa tạo được đặc trưng khuôn mặt:',warning)}
   return {photo,descriptor,warning};
 }finally{URL.revokeObjectURL(url)}
}
const vecDist=(a,b)=>Math.sqrt(a.reduce((acc,v,i)=>acc+(v-b[i])**2,0));
async function getGps(){if(!navigator.geolocation)throw Error('Thiết bị không hỗ trợ định vị GPS.');return await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lon:p.coords.longitude,accuracy:p.coords.accuracy}),e=>reject(Error(e.code===1?'Bạn chưa cấp quyền vị trí. Hãy bật GPS và cho phép trình duyệt truy cập.':e.code===3?'GPS quá thời gian chờ. Hãy ra khu vực thoáng và thử lại.':'Không xác định được vị trí.')), {enableHighAccuracy:true,timeout:17000,maximumAge:0}))}
function cleanCamera(){if(currentStream){for(const t of currentStream.getTracks())t.stop();currentStream=null}}
function closeModal(){cleanCamera();MODAL.hidden=true;MODAL.innerHTML=''}
function showModal(title,body){MODAL.hidden=false;MODAL.innerHTML=`<div class="modal-card"><div class="modal-head"><h3>${esc(title)}</h3><button class="small-button" data-action="close-modal" aria-label="Đóng">✕ Đóng</button></div>${body}</div>`}
async function startScan(){showModal('Quét khuôn mặt',`<div class="camera"><video id="cam" autoplay muted playsinline></video><div class="camera-frame"></div><div class="camera-chip" id="cam-status">Đang xin quyền camera trước…</div></div><button class="primary wide" id="capture" disabled>📸 Chụp để điểm danh</button><p class="form-note">Cần đúng khuôn mặt và tọa độ trong vòng 100 m. Camera và GPS dùng HTTPS hoặc localhost.</p>`);try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Trình duyệt không hỗ trợ camera; cần HTTPS hoặc localhost.');currentStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:720},height:{ideal:960}},audio:false});const v=$('#cam');if(!v){cleanCamera();return}v.srcObject=currentStream;await v.play();$('#cam-status').textContent='Đưa mặt vào khung và nhìn thẳng camera';$('#capture').disabled=false;$('#capture').onclick=async()=>{const btn=$('#capture');btn.disabled=true;$('#cam-status').textContent='Đang nhận diện khuôn mặt…';try{const vector=await descriptorOf(v);cleanCamera();showModal('Đang kiểm tra',`<div class="panel" style="text-align:center;padding:25px"><div class="big">🔎</div><h3>Đã quét khuôn mặt</h3><p id="scan-progress">Đang xác minh GPS và điểm danh…</p></div>`);await finishScan(vector)}catch(e){showResult(false,'Không thể nhận diện',prettyError(e))}}}catch(e){showResult(false,'Không bật được camera',prettyError(e))}}
async function finishScan(vector){let gps;try{gps=await getGps()}catch(e){showResult(false,'FALSE – CHƯA ĐIỂM DANH',prettyError(e));return}let answer;
try{if(CLOUD){answer=(await cloudCall('punch',{vector,gps})).data}else{let match=null,best=Infinity;for(const m of db.members.filter(m=>m.active&&Array.isArray(m.descriptor))){const d=vecDist(vector,m.descriptor);if(d<best){match=m;best=d}}if(!match||best>THRESHOLD){answer={success:false,title:'Khuôn mặt không khớp',message:'Không có thành viên nào khớp với ảnh đã đăng ký.'}}else{const dist=distance(gps.lat,gps.lon,LAT,LON);if(gps.accuracy>MAX_ACCURACY){answer={success:false,title:'Vị trí chưa đủ chính xác',name:match.name,icon:match.icon,message:`Đã nhận ra ${match.name}, nhưng sai số GPS ${Math.round(gps.accuracy)} m (yêu cầu ≤ ${MAX_ACCURACY} m). Hãy ra nơi thoáng và thử lại.`}}else if(dist>RADIUS){answer={success:false,title:'Không đúng điểm tập',name:match.name,icon:match.icon,message:`${match.name} đang cách sân khoảng ${Math.round(dist)} m, vượt quá bán kính 100 m. Không được tính điểm danh.`}}else if(!dateIsTraining(today(),db.settings)){answer={success:false,title:'Hôm nay không có lịch tập',name:match.name,icon:match.icon,message:'Ngày hôm nay chưa được quản trị thiết lập lịch tập; không ghi điểm danh.'}}else if(localHHMM()<db.settings.start||localHHMM()>db.settings.end){answer={success:false,title:'Ngoài giờ điểm danh',name:match.name,icon:match.icon,message:`Giờ điểm danh ${db.settings.start}–${db.settings.end}.`}}else if(db.punches.some(p=>p.memberId===match.id&&p.date===today())){answer={success:true,already:true,name:match.name,icon:match.icon,message:'Bạn đã được ghi nhận điểm danh hôm nay.'}}else{const late=localHHMM()>db.settings.late;db.punches.push({id:uid(),memberId:match.id,date:today(),at:new Date().toISOString(),late,gpsDistance:Math.round(dist),gpsAccuracy:Math.round(gps.accuracy)});save();answer={success:true,name:match.name,icon:match.icon,message:`Điểm danh thành công lúc ${localHHMM()} · Cách sân ${Math.round(dist)} m${late?' · Đi muộn':''}.`}}}}
}catch(e){answer={success:false,title:'Lỗi máy chủ',message:prettyError(e)}}showResult(!!answer.success,answer.success?'Điểm danh thành công':answer.title||'FALSE – KHÔNG ĐIỂM DANH',answer.message||'',answer.name,answer.icon)}
function showResult(ok,title,message,name,icon){cleanCamera();showModal('Kết quả điểm danh',`<div class="result ${ok?'yes':'no'}"><div class="big">${ok?'✅':'❌'}</div>${name?`<div style="font-size:24px;margin:6px">${esc(icon||'🏐')} ${esc(name)}</div>`:''}<strong>${esc(title)}</strong><p>${esc(message)}</p></div><button class="primary wide" data-action="close-modal">Đóng</button>`)}
function dateIsTraining(d,s){return ((s.weekdays||[]).includes(dayOfWeek(d))||(s.extraDates||[]).includes(d))&&!(s.skipDates||[]).includes(d)}
async function saveMember(form){
 const fd=new FormData(form),name=String(fd.get('name')||'').trim(),icon=String(fd.get('icon')||'🏐').trim(),joined=String(fd.get('joined')),file=fd.get('photo');
 if(!name)throw Error('Hãy nhập tên thành viên.');
 const r=await photoFileToFace(file,form);
 const m={id:uid(),name,icon,joined,photo:r.photo,descriptor:r.descriptor,active:true};
 uploadStatus(form,'Đang ghi dữ liệu thành viên…');
 if(CLOUD){await adminRequest('admin_member_upsert',{member:m})}else{
    db.members.push(m);try{save()}catch(e){db.members.pop();throw e}
 }
 await loadPublic();renderAdmin();
 notify(r.warning?'✅ Đã lưu ảnh và thành viên. Chưa đăng ký được khuôn mặt.':'✅ Đã lưu thành viên và ảnh nhận diện.');
 if(r.warning)showModal('Ảnh đã lưu – cần đăng ký nhận diện',`<div class="warn-banner">Ảnh thành viên đã được lưu. Tuy nhiên hệ thống chưa tạo được dữ liệu nhận diện: ${esc(r.warning)}. Thành viên <b>chưa thể điểm danh bằng khuôn mặt</b>. Hãy vào <b>Thành viên → Sửa</b>, tải lại ảnh rõ nét và thử khi Internet ổn định.</div><button class="primary wide" data-action="close-modal">Đã hiểu</button>`);
}
function editMember(id){const m=db.members.find(x=>x.id===id);if(!m)return;showModal('Sửa thành viên',`<form id="edit-member-form" class="stack"><input type="hidden" name="id" value="${esc(m.id)}"><label class="field">Họ tên<input name="name" required value="${esc(m.name)}"></label><div class="grid2"><label class="field">Icon<input name="icon" value="${esc(m.icon)}"></label><label class="field">Ngày tham gia<input type="date" name="joined" value="${esc(m.joined)}"></label></div><label class="field">Thay ảnh nhận diện (bỏ trống nếu giữ nguyên)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/*"></label><div class="photo-preview" aria-live="polite">Giữ nguyên ảnh hiện tại nếu không chọn ảnh mới.</div><button type="submit" class="primary wide">Lưu thay đổi</button></form><button class="secondary wide" data-action="delete-member" data-id="${esc(id)}">Tạm ngừng thành viên (giữ lịch sử)</button><button class="danger wide" data-action="purge-member" data-id="${esc(id)}">🗑 Xóa vĩnh viễn thành viên và dữ liệu</button>`)}
function askPurgeMember(id){
 const m=db.members.find(x=>x.id===id);if(!m)throw Error('Không tìm thấy thành viên cần xóa.');
 showModal('XÓA VĨNH VIỄN',`<div class="warn-banner"><b>⚠️ Thao tác không thể hoàn tác.</b><p>Xóa <strong>${esc(m.name)}</strong> khỏi danh sách, đồng thời xóa ảnh, đặc trưng nhận diện, lượt điểm danh, điều chỉnh công và các khoản phạt gắn với người này.</p><p>Báo cáo các kỳ trước sẽ được tính lại và <strong>không còn tên người đã xóa</strong>. Muốn giữ chứng từ, hãy xuất/sao lưu trước.</p></div><form id="purge-member-form" class="stack"><input type="hidden" name="memberId" value="${esc(m.id)}"><label class="field">Nhập chính xác tên <strong>${esc(m.name)}</strong> để xác nhận<input name="confirmation" required autocomplete="off" placeholder="Nhập lại họ tên"></label><button type="submit" class="danger wide">XÁC NHẬN XÓA VĨNH VIỄN</button></form><button class="secondary wide" data-action="close-modal">Hủy, không xóa</button>`);
}
async function purgeMember(form){
 const fd=new FormData(form),id=String(fd.get('memberId')||'');
 const m=db.members.find(x=>x.id===id);if(!m)throw Error('Thành viên không còn tồn tại hoặc đã bị xóa.');
 const confirmation=String(fd.get('confirmation')||'').trim();
 if(confirmation!==m.name)throw Error('Họ tên nhập lại không trùng. Chưa xóa dữ liệu.');
 if(!confirm('XÓA VĨNH VIỄN '+m.name+' cùng toàn bộ ảnh, điểm danh và tiền phạt? Không thể hoàn tác.'))return;
 formStatus(form,'Đang xóa dữ liệu thành viên…','info');
 if(CLOUD){
   await adminRequest('admin_member_purge',{id,confirmation});
 }else{
   const previous={members:db.members,punches:db.punches,overrides:db.overrides,penalties:db.penalties,audit:db.audit};
   db.members=db.members.filter(x=>x.id!==id);
   db.punches=db.punches.filter(x=>x.memberId!==id);
   db.overrides=db.overrides.filter(x=>x.memberId!==id);
   db.penalties=db.penalties.filter(x=>x.memberId!==id);
   db.audit=(db.audit||[]).filter(x=>x.memberId!==id);
   try{save()}catch(e){Object.assign(db,previous);throw e}
 }
 reportData=null;expandedMember=null;
 closeModal();await loadPublic();renderAdmin();
 notify('✅ Đã xóa vĩnh viễn thành viên và dữ liệu liên quan.');
}
async function updateMember(form){
 const fd=new FormData(form),m=db.members.find(x=>x.id===fd.get('id'));
 if(!m)throw Error('Không thấy thành viên cần sửa.');
 const name=String(fd.get('name')||'').trim(),joined=String(fd.get('joined')||'');
 if(!name)throw Error('Hãy nhập tên thành viên.');
 const copy={...m,name,icon:String(fd.get('icon')||'🏐').trim(),joined};
 const file=fd.get('photo');let warning='';
 if(file&&file.size){
   const face=await photoFileToFace(file,form);
   copy.photo=face.photo;
   // Không giữ mẫu khuôn mặt cũ khi người quản trị thay ảnh mà mẫu mới chưa đăng ký.
   copy.descriptor=face.descriptor;
   warning=face.warning;
 }
 uploadStatus(form,'Đang lưu thay đổi…');
 if(CLOUD){await adminRequest('admin_member_upsert',{member:copy})}else{
   const old={...m};Object.assign(m,copy);
   try{save()}catch(e){Object.assign(m,old);throw e}
 }
 closeModal();await loadPublic();renderAdmin();
 notify(warning?'✅ Ảnh đã được lưu. Cần đăng ký lại khuôn mặt.':'✅ Đã lưu thay đổi thành công.');
 if(warning)showModal('Đã lưu ảnh nhưng chưa nhận diện',`<div class="warn-banner">Ảnh đã lưu, nhưng không tạo được dữ liệu nhận diện: ${esc(warning)}. Người này <b>chưa thể điểm danh bằng khuôn mặt</b>. Hãy thử lại với ảnh chính diện rõ nét khi mạng ổn định.</div><button class="primary wide" data-action="close-modal">Đã hiểu</button>`);
}
function parseDates(s){const a=String(s||'').split(/[;,\n]/).map(v=>v.trim()).filter(Boolean);if(a.some(v=>!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(fmtDateObj(v).getTime())))throw Error('Ngày bổ sung/hủy phải có dạng YYYY-MM-DD');return [...new Set(a)].sort()}
async function saveSchedule(form){const f=new FormData(form);const s={...db.settings,weekdays:f.getAll('day').map(Number),start:String(f.get('start')),late:String(f.get('late')),end:String(f.get('end')),extraDates:parseDates(f.get('extraDates')),skipDates:parseDates(f.get('skipDates')),lat:LAT,lon:LON,radius:RADIUS};if(!(s.start<s.late&&s.late<s.end))throw Error('Giờ bắt đầu phải sớm hơn giờ tính muộn và giờ kết thúc');if(CLOUD)await adminRequest('admin_settings',{settings:s});else{db.settings=s;save()}await loadPublic();renderAdmin();notify('Đã lưu lịch tập')}
async function saveBaseFines(form){const f=new FormData(form),absence=safeInt(f.get('absence')),late=safeInt(f.get('late'));if([absence,late].some(v=>v<0||v>10000000))throw Error('Mức phạt phải từ 0 đến 10.000.000đ');if(CLOUD)await adminRequest('admin_base_fines',{absence,late});else{db.rules.find(r=>r.kind==='absence').amount=absence;db.rules.find(r=>r.kind==='late').amount=late;db.settings.fineHistory=db.settings.fineHistory||[];db.settings.fineHistory=db.settings.fineHistory.filter(h=>h.from!==today());db.settings.fineHistory.push({from:today(),absence,late});save()}renderAdmin();notify('Đã cập nhật mức phạt')}
async function addRule(form){const f=new FormData(form),rule={id:uid(),name:String(f.get('name')).trim(),kind:'custom',amount:safeInt(f.get('amount')),active:true};if(!rule.name||rule.amount<0||rule.amount>10000000)throw Error('Quy định chưa hợp lệ');if(CLOUD)await adminRequest('admin_rule_add',{rule});else{db.rules.push(rule);save()}renderAdmin();notify('Đã thêm quy định')}
async function saveOverride(form){const f=new FormData(form),memberId=String(f.get('memberId')),date=String(f.get('date')),status=String(f.get('status')),reason=String(f.get('reason')).trim();if(reason.length<5||date>today())throw Error('Vui lòng nhập lý do tối thiểu 5 ký tự và ngày không ở tương lai');if(CLOUD)await adminRequest('admin_override',{memberId,date,status,reason});else{db.overrides=db.overrides.filter(v=>!(v.memberId===memberId&&v.date===date));if(status!=='clear')db.overrides.push({memberId,date,status,reason,by:'Quản trị thử nghiệm',at:new Date().toISOString()});db.audit.push({memberId,date,status,reason,at:new Date().toISOString()});save()}renderAdmin();notify('Đã lưu điều chỉnh và nhật ký')}
async function addExtraFine(form){const f=new FormData(form),rule=db.rules.find(r=>r.id===f.get('ruleId')&&r.kind==='custom');if(!rule)throw Error('Hãy thêm quy định trước');const p={id:uid(),memberId:String(f.get('memberId')),date:String(f.get('date')),ruleId:rule.id,amount:rule.amount,reason:String(f.get('reason')).trim()};if(!p.reason)throw Error('Nhập lý do');if(CLOUD)await adminRequest('admin_penalty',{penalty:p});else{db.penalties.push(p);save()}renderAdmin();notify('Đã ghi nhận mức phạt bổ sung')}
async function onForm(e){
 e.preventDefault();const form=e.target,formId=form.getAttribute('id'),btn=form.querySelector('button[type="submit"]');
 const oldText=btn?btn.textContent:'';
 if(btn){btn.disabled=true;btn.textContent='⏳ Đang xử lý – không đóng trang…'}
 if(formId==='member-form'||formId==='edit-member-form')uploadStatus(form,'Đang xử lý yêu cầu…');
 try{
  if(formId==='login-form')await doLogin(form);
  else if(formId==='member-form')await saveMember(form);
  else if(formId==='edit-member-form')await updateMember(form);
  else if(formId==='purge-member-form')await purgeMember(form);
  else if(formId==='schedule-form')await saveSchedule(form);
  else if(formId==='base-fines-form')await saveBaseFines(form);
  else if(formId==='custom-rule-form')await addRule(form);
  else if(formId==='override-form')await saveOverride(form);
  else if(formId==='extra-fine-form')await addExtraFine(form);
 }catch(err){
   const msg=prettyError(err);notify('⚠ '+msg);
   formStatus(form,'❌ CHƯA LƯU ĐƯỢC: '+msg,'error');
 }finally{if(btn&&btn.isConnected){btn.disabled=false;btn.textContent=oldText}}
}
async function onClick(e){const el=e.target.closest('[data-action]');if(!el)return;const a=el.dataset.action,id=el.dataset.id;try{if(a==='scan')await startScan();else if(a==='close-modal')closeModal();else if(a==='admin')renderAdmin();else if(a==='home')renderHome();else if(a==='view-report')await updateReport();else if(a==='logout'){adminSession=false;sessionToken='';sessionStorage.removeItem('tap_admin_token');renderHome();notify('Đã đăng xuất')}else if(a==='tab'){tab=el.dataset.value;renderAdmin()}else if(a==='scope'){reportScope=el.dataset.value;expandedMember=null;await updateReport()}else if(a==='detail'){expandedMember=expandedMember===id?null:id;renderReport()}else if(a==='csv')exportCsv();else if(a==='png')await exportPng();else if(a==='edit-member')editMember(id);else if(a==='purge-member')askPurgeMember(id);else if(a==='toggle-member'){const m=db.members.find(x=>x.id===id);if(!m)return;if(CLOUD)await adminRequest('admin_member_toggle',{id,active:!m.active});else{m.active=!m.active;save()}await loadPublic();renderAdmin()}else if(a==='delete-member'){if(!confirm('Xóa thành viên khỏi danh sách? Các lượt điểm danh cũ vẫn được giữ trong nhật ký.'))return;if(CLOUD)await adminRequest('admin_member_toggle',{id,active:false});else{db.members.find(m=>m.id===id).active=false;save()}closeModal();await loadPublic();renderAdmin();notify('Đã ngừng thành viên; lịch sử vẫn được giữ')}else if(a==='delete-rule'){if(!confirm('Xóa quy định này?'))return;if(CLOUD)await adminRequest('admin_rule_delete',{id});else{db.rules=db.rules.filter(r=>r.id!==id);save()}renderAdmin()}else if(a==='backup'){const blob=new Blob([JSON.stringify(db,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`Sao_luu_bong_chuyen_${today()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}else if(a==='restore'){const f=$('#restore-file')?.files?.[0];if(!f)throw Error('Hãy chọn tệp sao lưu JSON');if(!confirm('Khôi phục sẽ thay thế dữ liệu thử hiện có. Tiếp tục?'))return;const o=JSON.parse(await f.text());if(!Array.isArray(o.members)||!o.settings)throw Error('Không phải file sao lưu hợp lệ');db=o;save();adminSession=false;renderHome();notify('Đã khôi phục dữ liệu')}
}catch(err){notify('⚠ '+prettyError(err))}}
async function onChange(e){const t=e.target;
 if(t.matches('input[type="file"][name="photo"]')){
    const form=t.closest('form'),f=t.files?.[0],el=form?.querySelector('.photo-preview');
    if(el){el.textContent=f?`📸 Đã chọn: ${f.name} (${(f.size/1024/1024).toFixed(2)} MB). Nhấn Lưu thay đổi để ghi dữ liệu.`:'Chưa chọn ảnh mới.'}
    return;
 }
 if(t.id==='report-month'){reportMonth=t.value;expandedMember=null;await updateReport()}else if(t.id==='report-year'){reportYear=+t.value;expandedMember=null;await updateReport()}else if(t.id==='report-week'){reportWeek=t.value;expandedMember=null;await updateReport()}}
$('#nav-home').onclick=()=>{reportTapCount=0;adminTapLockUntil=0;renderHome()};$('#nav-report').onclick=async()=>{const now=Date.now();if(now<adminTapLockUntil)return;reportTapCount=now-lastReportTap<1200?reportTapCount+1:1;lastReportTap=now;if(reportTapCount>=3){reportTapCount=0;adminTapLockUntil=now+900;renderAdmin();return}if(page!=='report')await updateReport();else if(reportTapCount===2)notify('Chạm thêm 1 lần để vào đăng nhập quản trị');};
document.addEventListener('click',onClick);document.addEventListener('submit',onForm);document.addEventListener('change',onChange);
MODAL.addEventListener('click',e=>{if(e.target===MODAL)closeModal()});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!MODAL.hidden)closeModal()});
async function init(){try{await loadPublic();}catch(e){notify('Chưa kết nối Supabase: '+prettyError(e));publicData={members:db.members,settings:db.settings}}renderHome()}
init();
})();
