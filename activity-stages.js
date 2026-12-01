import { coatBands } from './ear-camera.js';
import { FACE_SPOTS } from './activity-face-spots.js';
import { nailRimAt } from './activity-nail.js';

const radians = degrees => degrees * Math.PI / 180;
function mark(x, y, pullDegrees, w, h, material, resistance, extra = {}) {
  const pull = radians(pullDegrees);
  return {x, y, dirX:Math.cos(pull), dirY:Math.sin(pull), w, h,
    material, resistance, angle:0, shape:material, ...extra};
}

function stage(kind, id, name, image, focus, targets, details = {}) {
  const n = String(id).padStart(2, '0');
  return {kind, id, name, image:'./assets/'+image+'.webp', focus, targets,
    thumb:'./assets/'+kind+'-'+n+'-thumb.webp', ...details};
}

// Landmarks lie on the near canal wall. Screen-space pull directions aim away
// from each wall into the free opening; no target is placed on the eardrum.
const wall = {
  leftHigh: [.27,.40,20], left: [.25,.53,8], leftLow: [.28,.64,-31],
  rightHigh: [.73,.40,151], right: [.755,.52,172], rightLow: [.72,.63,-149],
  floorLeft: [.415,.716,-72], floor: [.50,.742,-89], floorRight: [.598,.708,-109],
  roofLeft: [.43,.32,66], roofRight: [.58,.32,116]
};
function wax(position, width, height, rotation, resistance=1, offsetX=0, offsetY=0) {
  const [x,y,pull] = wall[position];
  return {x:x+offsetX,y:y+offsetY,pull,width,height,rotation,resistance,position};
}
// Earlier deposits keep their indices. New wall positions are appended so a
// partially cleared older stage resumes with the same pieces already gone.
const waxLevels = [
  ['浮いた縁と大きな薄片', [
    wax('left',35,19,-68,.78), wax('rightHigh',37,22,46,.79),
    wax('floor',60,34,4,.84), wax('roofLeft',32,23,-27,.77), wax('rightLow',33,18,-49,.79)
  ]],
  ['入口を囲む湿った耳垢', [
    wax('floor',26,16,8,.80), wax('leftHigh',53,33,-49,.87), wax('right',37,24,70,.84),
    wax('floorRight',33,23,-19,.86), wax('roofRight',30,23,25,.82)
  ]],
  ['右壁に重なる薄片', [
    wax('rightHigh',31,19,54,.96), wax('rightHigh',31,14,38,1,.026,.044),
    wax('left',63,36,-77,.98), wax('floorLeft',32,22,21,.93),
    wax('floorRight',46,24,-31,.95), wax('roofLeft',37,19,-20,.91)
  ]],
  ['左壁に沿う湿ったかたまり', [
    wax('leftHigh',41,12,-69,.90), wax('leftLow',28,12,-49,.96),
    wax('floor',62,34,3,1.0), wax('rightLow',32,22,-59,.94),
    wax('rightHigh',44,28,50,.94), wax('roofRight',33,21,23,.92)
  ]],
  ['底のカーブに沿う薄片', [
    wax('floorLeft',29,14,23,1), wax('floor',36,14,3,1.02), wax('floorRight',25,12,-25,1.06),
    wax('leftHigh',44,26,-59,.94), wax('leftLow',37,24,-39,.98),
    wax('roofRight',65,39,27,1.05), wax('right',47,24,75,1.0)
  ]],
  ['右壁に粘る耳垢', [
    wax('rightHigh',27,16,41,1.16), wax('right',39,18,78,1.25), wax('rightLow',29,19,-53,1.18),
    wax('left',69,41,-73,1.20), wax('roofLeft',34,23,-17,1.13),
    wax('floorLeft',44,26,21,1.17), wax('floorRight',36,24,-19,1.15)
  ]],
  ['崩れやすい層', [
    wax('leftHigh',26,14,-54,.86), wax('left',37,19,-74,.90), wax('leftLow',32,15,-54,.85),
    wax('leftLow',23,12,-35,.83,.026,.028), wax('rightHigh',65,32,49,1.01),
    wax('rightLow',38,23,-42,.91), wax('floor',58,33,4,.97), wax('roofLeft',35,21,-25,.88)
  ]],
  ['上と下の湿った耳垢', [
    wax('roofLeft',29,17,-29,1.10), wax('roofRight',25,16,30,1.16),
    wax('floorLeft',27,18,30,1.12), wax('floorRight',36,20,-24,1.22),
    wax('rightHigh',46,28,55,1.13), wax('rightLow',72,40,-58,1.24),
    wax('left',42,27,-76,1.17), wax('leftLow',35,22,-51,1.14)
  ]],
  ['両壁の厚い片と薄い片', [
    wax('leftHigh',31,11,-52,.88), wax('leftLow',39,24,-50,1.27), wax('rightHigh',34,21,59,1.20),
    wax('right',28,11,78,.86), wax('rightLow',34,13,-62,.91), wax('roofLeft',61,38,-19,1.08),
    wax('roofRight',35,22,29,.96), wax('floorLeft',76,41,25,1.15), wax('floorRight',38,23,-26,.97)
  ]],
  ['曲面に広がる耳垢', [
    wax('leftLow',36,21,-41,1.19), wax('floorLeft',35,21,28,1.23), wax('floor',40,20,0,1.30),
    wax('floorRight',36,21,-26,1.24), wax('rightLow',39,20,-56,1.28), wax('right',37,22,78,1.34),
    wax('rightHigh',70,42,51,1.24), wax('roofLeft',42,28,-20,1.17),
    wax('roofRight',38,24,26,1.20), wax('left',79,45,-72,1.28)
  ]]
];
const ear = waxLevels.map(([name, pieces], i) => {
  const material = i%2 ? 'wet' : 'dry';
  const targets=pieces.map((p,j)=>{
    const plane=j%3===1?'entry':'canal';
    const depth=plane==='entry'?[.47,.54,.59][Math.floor(j/3)%3]:[.78,.85,.96,.89][j%4];
    const tenacious=material==='wet' && i>=7 && (j%3===0 || j===pieces.length-1);
    return mark(p.x,p.y,p.pull,p.width,p.height,material,tenacious?1.9+i*.035:p.resistance,
      {angle:radians(p.rotation),wall:p.position,plane,depth,tenacious});
  });
  // These are additional pieces, so the indices of all pre-camera saved
  // deposits, including partially fractured flakes, stay stable.
  const bands=i>=8?[0,1,2]:i===7?[0,1]:i===6?[1]:[];
  for(const band of bands){
    const [l,t,r,b]=coatBands[band],x=(l+r)/2,y=(t+b)/2;
    const angle=Math.atan2(.5-y,.5-x)*180/Math.PI;
    targets.push(mark(x,y,angle,(r-l)*380,(b-t)*570,material,
      material==='wet'?2.16:1.23,{wall:'auricle',plane:'outer',depth:0,coatBand:band,tenacious:material==='wet'}));
  }
  const names={6:'外耳に重なる薄片',7:'耳のひだにこびりつく耳垢',8:'耳を覆う乾いた層',9:'耳全体を覆う粘りの強い耳垢'};
  return stage('ear',i+1,names[i]||name,'ear-canal',.5,targets,
    {wax:material,previewDepth:bands.length?0:targets[0].depth});
});

// Position x is measured along the photographed free edge. Even the short
// bits sit behind this line; their individual tips emerge on the skin side.
function nailTarget(x, material, w, h, pull, resistance=1, extra={}) {
  const outward = 90+(pull-90)*.52;
  return mark(x,nailRimAt(x),outward,w,h,material,resistance,extra);
}
const nailLevels = [
  ['一本の黒い繊維', [nailTarget(.50,'straight',36,6,84,.78)]],
  ['爪先の短い糸くず', [nailTarget(.40,'straight',22,6,94,.83),nailTarget(.58,'straight',18,5,77,.88)]],
  ['横に寝た平たい繊維', [nailTarget(.42,'spread',39,7,16,1.02),nailTarget(.65,'straight',23,6,102,.88)]],
  ['ふわふわの糸くず', [nailTarget(.37,'fluff',25,21,109,.83),nailTarget(.53,'fluff',33,25,83,.95),nailTarget(.68,'fluff',20,16,65,.91)]],
  ['隅の皮片と糸くず', [nailTarget(.24,'sheet',22,15,121,1.05),nailTarget(.33,'fluff',20,15,110,.91),nailTarget(.69,'straight',28,7,67,.96)]],
  ['扇状に開いた繊維', [nailTarget(.325,'spread',31,12,143,1),nailTarget(.43,'spread',29,14,107,1.04),nailTarget(.56,'spread',32,12,75,1.06),nailTarget(.665,'spread',31,14,43,1.01)]],
  ['塊の下の汚れ', [nailTarget(.51,'fluff',37,24,83,1.12),nailTarget(.506,'grime',24,17,94,1.16,{coveredBy:0}),nailTarget(.32,'straight',27,7,111,1),nailTarget(.69,'crumb',13,9,65,1.02)]],
  ['爪の横のささくれ', [nailTarget(.221,'hangnail',26,12,126,1.06),nailTarget(.29,'fluff',24,15,108,.97),nailTarget(.43,'straight',26,6,103,1.02),nailTarget(.57,'fluff',26,17,74,1.04),nailTarget(.70,'straight',27,8,64,1.08)]],
  ['長い繊維の下の粒', [nailTarget(.48,'spread',53,8,14,1.18),nailTarget(.48,'crumb',12,9,92,.91,{coveredBy:0}),nailTarget(.55,'crumb',10,8,77,.93,{coveredBy:0}),nailTarget(.31,'fluff',22,14,112,.96),nailTarget(.67,'straight',30,7,64,1.04)]],
  ['爪先いっぱいのほこり', [nailTarget(.235,'hangnail',23,13,125,1.13),nailTarget(.305,'grime',25,18,108,1.15),nailTarget(.415,'spread',35,12,32,1.17),nailTarget(.53,'fluff',27,21,83,1.09),nailTarget(.63,'crumb',17,10,69,1.06),nailTarget(.73,'straight',36,7,55,1.14)]]
];
// The exposed coverage rises from a single filament to an uninterrupted
// packed rim. Per-piece regions clear separately and keep their original IDs.
const rimCoverage = [0,.12,.20,.29,.39,.51,.65,.78,.89,1];
const nail = nailLevels.map(([name, targets], i) =>
  stage('nail',i+1,name,'nail-base',.60,targets,{rimCoverage:rimCoverage[i]}));

const hairMaterial = {
  dark:          {shape:'straight',color:'#38291f',w:3.7,h:29,resistance:.83},
  coarse:        {shape:'straight',color:'#2c211e',w:7.7,h:35,resistance:1.22},
  short:         {shape:'straight',color:'#352a25',w:7.1,h:18,resistance:1.15},
  bent:          {shape:'bent',color:'#49352a',w:4.8,h:35,resistance:1.02},
  curly:         {shape:'curly',color:'#32251e',w:5.9,h:38,resistance:1.13},
  white:         {shape:'straight',color:'#e1dbcc',w:4.2,h:32,resistance:.79},
  'white-coarse':{shape:'straight',color:'#eee5cf',w:7.3,h:35,resistance:1.16}
};
function strand(x,y,material,pull,length) {
  const strand = hairMaterial[material];
  return mark(x,y,pull,strand.w,length || strand.h,material,strand.resistance,
    {shape:strand.shape,color:strand.color});
}
// Coordinates and growth angles are registered to the clean photograph for
// each numbered stage. The frame keeps the identifying joint, brow or navel
// visible next to the working area at different screen aspect ratios.
const hairLevels = [
  ['すねの細い毛', 'shin-a', [.19,.06,.78,.74], [
    strand(.49,.48,'dark',74,25)
  ]],
  ['前腕の長さの違う毛', 'forearm-a', [.20,.26,.83,.87], [
    strand(.405,.39,'dark',55,19),strand(.61,.55,'dark',66,29)
  ]],
  ['眉の縁の細い毛', 'brow-a', [.13,.28,.83,.72], [
    strand(.29,.464,'dark',-155,19),strand(.52,.311,'dark',-163,17),strand(.70,.505,'dark',-144,18)
  ]],
  ['お腹の細い毛と太い毛', 'abdomen-a', [.23,.30,.77,.73], [
    strand(.39,.504,'dark',55,19),strand(.574,.49,'coarse',117,23),
    strand(.465,.57,'coarse',72,26),strand(.554,.632,'dark',102,23)
  ]],
  ['脇の短く太い毛', 'axilla-a', [.23,.24,.77,.76], [
    strand(.395,.413,'short',112,15),strand(.533,.393,'short',84,16),
    strand(.473,.487,'short',126,18),strand(.584,.532,'short',97,17),strand(.477,.590,'short',65,16)
  ]],
  ['すねの曲がった毛', 'shin-b', [.17,.20,.76,.88], [
    strand(.38,.32,'bent',82,27),strand(.59,.34,'dark',103,26),
    strand(.45,.44,'bent',89,26),strand(.57,.52,'dark',104,25),
    strand(.34,.585,'dark',68,23),strand(.475,.665,'bent',102,25)
  ]],
  ['脇のくせ毛', 'axilla-b', [.23,.22,.79,.78], [
    strand(.38,.395,'curly',119,26),strand(.54,.368,'curly',107,22),
    strand(.59,.45,'bent',103,23),strand(.462,.475,'curly',134,26),
    strand(.402,.564,'curly',104,25),strand(.552,.576,'curly',69,25),strand(.48,.654,'dark',76,23)
  ]],
  ['前腕に混じる白い毛', 'forearm-b', [.18,.21,.83,.82], [
    strand(.52,.294,'dark',119,23),strand(.70,.327,'white',123,24),
    strand(.415,.396,'dark',115,22),strand(.575,.443,'white',128,26),
    strand(.685,.472,'dark',113,24),strand(.312,.543,'white',110,22),
    strand(.466,.592,'dark',123,25),strand(.367,.687,'white',110,26)
  ]],
  ['眉の上下に混じる白い毛', 'brow-b', [.11,.26,.90,.73], [
    strand(.184,.536,'short',-51,14),strand(.283,.382,'white-coarse',-40,16),
    strand(.366,.506,'curly',-34,15),strand(.416,.341,'curly',-28,16),
    strand(.497,.474,'short',-24,14),strand(.55,.318,'white-coarse',-19,16),
    strand(.634,.459,'short',-14,15),strand(.707,.330,'white-coarse',-7,17),strand(.79,.452,'curly',11,14)
  ]],
  ['へその下に集まる腹毛', 'abdomen-b', [.22,.27,.79,.695], [
    strand(.408,.452,'dark',51,18),strand(.564,.447,'short',132,15),
    strand(.363,.52,'curly',47,21),strand(.47,.513,'coarse',73,22),
    strand(.625,.516,'white',127,18),strand(.548,.55,'bent',105,21),
    strand(.42,.59,'short',59,16),strand(.60,.60,'white-coarse',117,19),
    strand(.495,.622,'curly',83,22),strand(.54,.662,'dark',111,20)
  ]]
];
const hair = hairLevels.map(([name,photo,hairFrame,targets],i) =>
  stage('hair',i+1,name,'hair-'+photo,(hairFrame[1]+hairFrame[3])/2,targets,{hairFrame}));

const faceNames = ['男性の頬','女性の頬とあご','そばかすのある両頬','男性のこめかみと頬',
  'ひげのあるあご','女性の頬の白ニキビ','男性の額とこめかみ','そばかすと両頬の白ニキビ',
  '男性の頬・あご・額','女性の顔全体'];
const facePhotos = [2,1,3,4,6,9,8,7,10,5];
// Rows correspond to levels; characters follow the photographed landmark order.
const coreTypes=['n','nn','nsn','nsbn','snbns','nsbsns','sbnsnss','ssbnssnb','sbssnssbs','ssbsnssbss'];
const pimple = FACE_SPOTS.map((spots,i) => {
  const id=i+1;
  const targets = spots.map(([x,y,landmark],j) => {
    const w = 12 + ((i+j)%3);
    const letter=coreTypes[i][j], pimpleType=({n:'normal',s:'stubborn',b:'overfull'})[letter];
    const pressCount=pimpleType==='stubborn' ? (id>=9?4:id>=6?3:2) : 1;
    return mark(x,y,-90,w,w*.85,'core',.88+i*.025,{landmark,pimpleType,pressCount});
  });
  return stage('pimple',id,faceNames[i],'face-'+String(facePhotos[i]).padStart(2,'0'),.50,targets);
});

export const ACTIVITY_STAGES = {ear, nail, hair, pimple};
