import assert from 'node:assert/strict';
import { analyzePersonalCoach, referenceAlgorithmHtm } from '../src/lib/personalCoachEngine.ts';

const caseT={id:'pll-t',mode:'PLL',name:'T-Perm',algorithm:"R U R' U' R' F R2 U' R' U' R U R' F'",setup:'',note:''};
const caseS={id:'oll-sune',mode:'OLL',name:'Sune',algorithm:"R U R' U R U2 R'",setup:'',note:''};
const caseU={id:'pll-ua',mode:'PLL',name:'Ua-Perm',algorithm:"R U' R U R U R U' R' U' R2",setup:'',note:''};
const catalog=[caseT,caseS,caseU];
const stage=(id,name,htm,phase=2100,span=1450,delay=600)=>({status:'matched',caseId:id,caseName:name,htm,phaseDurationMs:phase,movementSpanMs:span,firstMoveDelayMs:delay,stageStartMoveIndex:10,stageEndMoveIndex:20});
const unknown=()=>({status:'unknown',caseId:null,caseName:null,htm:null,phaseDurationMs:null,movementSpanMs:null,firstMoveDelayMs:null,stageStartMoveIndex:null,stageEndMoveIndex:null});
const solve=(id,pll=unknown(),oll=unknown())=>({solveId:id,durationMs:16000,crossColor:'White',f2lEndMoveIndex:10,pll,oll});
const attempt=(id,mode,ms,idx=1)=>({id:`a${idx}${id}`,caseId:id,mode,durationMs:ms,htm:14,createdAt:1700000000000+idx});
const tests=[];
function test(name,fn){fn();tests.push(name);}

test('Empty data means no bogus findings',()=>{
 const report=analyzePersonalCoach([],[],catalog);
 assert.equal(report.findings.length,0);
 assert.equal(report.analyzedSolves,0);
});
test('Count canonical T-perm reference moves',()=>{
 assert.equal(referenceAlgorithmHtm(caseT.algorithm),14);
 assert.equal(referenceAlgorithmHtm("x R U R' x'"),3);
 assert.equal(referenceAlgorithmHtm("[R,U]"),null);
});
test('Single 48 HTM T-Perm flagged as one-off observation',()=>{
 const report=analyzePersonalCoach([solve('t1',stage('pll-t','T-Perm',48,8970,8270,700))],[attempt('pll-t','PLL',1400)],catalog);
 const f=report.findings.find(x=>x.kind==='unusual_moves');
 assert.ok(f);
 assert.equal(f.evidence,'single');
 assert.equal(f.caseId,'pll-t');
 assert.match(f.description,/48 HTM/);
 assert.equal(report.recognizedPll,1);
 assert.equal(report.recognizedOll,0);
});
test('One bad solve is not an execution gap, needs multiple solves and training attempts',()=>{
 const report=analyzePersonalCoach([solve('t1',stage('pll-t','T-Perm',48,8970,8270,700))],[attempt('pll-t','PLL',1400)],catalog);
 assert.equal(report.findings.some(x=>x.kind==='slow_execution'),false);
});
test('Trainer comparisons require repeat data',()=>{
 const solves=[solve('t1',stage('pll-t','T-Perm',16,3500,2800,500)),solve('t2',stage('pll-t','T-Perm',15,3600,2700,600))];
 const attempts=[attempt('pll-t','PLL',1000,1),attempt('pll-t','PLL',990,2),attempt('pll-t','PLL',1100,3)];
 const f=analyzePersonalCoach(solves,attempts,catalog).findings.find(x=>x.kind==='slow_execution');
 assert.ok(f);
 assert.equal(f.evidence,'limited');
});
test('Slow transition needs 3 cases and is not labeled pure recognition',()=>{
 const solves=['1','2','3'].map(id=>solve(id,unknown(),stage('oll-sune','Sune',7,1700,800,900)));
 const f=analyzePersonalCoach(solves,[],catalog).findings.find(x=>x.kind==='long_transition');
 assert.ok(f);
 assert.match(f.description,/not pure algorithm recognition time/);
});
test('No trainer practice needs >=2 regular encounters',()=>{
 assert.equal(analyzePersonalCoach([solve('a',stage('pll-ua','Ua-Perm',11))],[],catalog).findings.some(x=>x.kind==='not_practiced'),false);
 assert.equal(analyzePersonalCoach([solve('a',stage('pll-ua','Ua-Perm',11)),solve('b',stage('pll-ua','Ua-Perm',11))],[],catalog).findings.some(x=>x.kind==='not_practiced'),true);
});
test('Skip and unknown are not mistaken for matched cases',()=>{
 const skip={...unknown(),status:'skip'};
 const report=analyzePersonalCoach([solve('a',skip,unknown())],[],catalog);
 assert.equal(report.skippedPll,1);
 assert.equal(report.caseSummaries.length,0);
});
test('Top 3 are unique cases',()=>{
 const solves=[solve('a',stage('pll-t','T-Perm',48)),solve('b',stage('pll-t','T-Perm',44))];
 const r=analyzePersonalCoach(solves,[],catalog);
 assert.equal(new Set(r.topFindings.map(x=>x.caseId)).size,r.topFindings.length);
});
test('Never infer an unknown case from its guessed label',()=>{
 const r=analyzePersonalCoach([solve('a',stage('pll-dne','Not In Catalog',99))],[],catalog);
 assert.equal(r.caseSummaries.length,0);
 assert.equal(r.findings.length,0);
});
console.log(`✅ ${tests.length} Personal Coach engine tests passed`);
for (const x of tests) console.log('  ·',x);
