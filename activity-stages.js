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
  const targets = pieces.map(p => mark(p.x,p.y,p.pull,p.width,p.height,material,p.resistance,
    {angle:radians(p.rotation),wall:p.position}));
  return stage('ear',i+1,name,'ear-canal',.5,targets,{wax:material});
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
const hairLevels = [
  ['細い黒い毛', [strand(.49,.52,'dark',-69)]],
  ['長さの違う二本', [strand(.43,.44,'dark',-110,20),strand(.57,.57,'dark',-54,38)]],
  ['向きの違う三本', [strand(.38,.46,'dark',-121),strand(.52,.57,'dark',-60),strand(.65,.43,'dark',27)]],
  ['細い毛と太い毛', [strand(.39,.41,'dark',-81),strand(.59,.39,'coarse',-119),strand(.48,.55,'coarse',-47),strand(.64,.66,'dark',-81)]],
  ['短く太い毛の集まり', [strand(.44,.46,'short',-113),strand(.55,.44,'short',-65),strand(.49,.53,'short',-91),strand(.60,.56,'short',-38),strand(.42,.61,'short',-129)]],
  ['曲がった毛とまっすぐな毛', [strand(.38,.36,'bent',-42),strand(.58,.38,'dark',-92),strand(.46,.49,'bent',-113),strand(.65,.50,'dark',-53),strand(.37,.62,'dark',-65),strand(.55,.68,'bent',-119)]],
  ['くせのある毛', [strand(.38,.37,'curly',-108),strand(.55,.36,'curly',-53),strand(.65,.46,'bent',-119),strand(.47,.47,'curly',-76),strand(.37,.57,'curly',-37),strand(.57,.59,'curly',-93),strand(.47,.68,'dark',-47)]],
  ['黒い毛と細い白い毛', [strand(.36,.36,'dark',-82),strand(.49,.32,'white',-51),strand(.63,.38,'dark',-108),strand(.42,.47,'white',-74),strand(.57,.51,'dark',-46),strand(.36,.61,'white',-117),strand(.49,.68,'dark',-60),strand(.65,.63,'white',-82)]],
  ['白髪・くせ毛・短い毛', [strand(.38,.34,'short',-52),strand(.52,.32,'white-coarse',-117),strand(.65,.37,'curly',-83),strand(.42,.45,'curly',-114),strand(.58,.47,'short',-54),strand(.35,.56,'white-coarse',-66),strand(.49,.57,'short',-119),strand(.64,.61,'white-coarse',-85),strand(.46,.69,'curly',-62)]],
  ['密集した毛', [strand(.37,.37,'dark',-113),strand(.49,.34,'short',-54),strand(.62,.38,'curly',-73),strand(.42,.45,'coarse',-48),strand(.56,.46,'white',-116),strand(.66,.51,'bent',-59),strand(.36,.56,'short',-93),strand(.49,.55,'white-coarse',-127),strand(.58,.63,'curly',-56),strand(.43,.66,'dark',-76)]]
];
const hair = hairLevels.map(([name,targets],i) => stage('hair',i+1,name,'hair-base',.50,targets));

const faceNames = ['男性の頬','女性の頬とあご','そばかすのある両頬','男性のこめかみと頬',
  'ひげのあるあご','女性の頬の白ニキビ','男性の額とこめかみ','そばかすと両頬の白ニキビ',
  '男性の頬・あご・額','女性の顔全体'];
const facePhotos = [2,1,3,4,6,9,8,7,10,5];
const pimple = FACE_SPOTS.map((spots,i) => {
  const id=i+1;
  const targets = spots.map(([x,y,landmark],j) => {
    const w = 12 + ((i+j)%3);
    return mark(x,y,-90,w,w*.85,'core',.88+i*.025,{landmark});
  });
  return stage('pimple',id,faceNames[i],'face-'+String(facePhotos[i]).padStart(2,'0'),.50,targets);
});

export const ACTIVITY_STAGES = {ear, nail, hair, pimple};
