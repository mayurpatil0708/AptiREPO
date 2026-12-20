import test from 'node:test'
import assert from 'node:assert/strict'
import {allocate,bandScore,flag,marks,mastery,palette,readiness,requeue} from '../src/domain/rules.ts'

test('mastery discounts limited evidence and readiness gives each section half', () => {
  const bands = {easy:{n:20,c:16,f:12},medium:{n:20,c:14,f:9},hard:{n:10,c:6,f:3}}
  assert.deepEqual(Object.values(bands).map(bandScore), [76,65,27])
  assert.ok(Math.abs(mastery(bands)-52.55) < 1e-10)
  assert.equal(bandScore({n:0,c:0,f:0}),0)
  assert.equal(bandScore({n:1,c:1,f:1}),5)
  assert.equal(bandScore({n:100,c:100,f:100}),100)
  assert.throws(() => bandScore({n:1,c:0,f:1}),RangeError)
  const sections = {'Quantitative Aptitude':Array(16).fill(60),'Reasoning Aptitude':Array(12).fill(50)}
  assert.equal(readiness(sections),55)
  sections['Reasoning Aptitude'].pop()
  assert.throws(() => readiness(sections),RangeError)
})

test('time threshold is inclusive, blanks get no speed label', () => {
  assert.equal(flag(true,90,90),'Fast & Right')
  assert.equal(flag(false,89,90),'Fast & Wrong/Guess')
  assert.equal(flag(false,91,90),'Slow & Wrong')
  assert.equal(flag(true,91,90),'Slow & Right')
  assert.equal(flag(null,91,90),null)
  assert.throws(() => flag(true,-5,90),RangeError)
})

test('mock scoring includes zero penalty and negative totals', () => {
  assert.equal([true,true,true,false,null].reduce((sum,x) => sum+marks(x,25),0),275)
  assert.equal(marks(false,0),0)
  assert.equal(marks(false,100),-100)
  assert.throws(() => marks(false,101),RangeError)
})

test('the palette preserves option zero and the independent review bit', () => {
  const state = {choice:null,visited:false,marked:false}
  assert.equal(palette(state),'Not visited')
  state.visited = true
  assert.equal(palette(state),'Visited, unanswered')
  state.marked = true
  assert.equal(palette(state),'Marked for review')
  state.choice = 0
  assert.equal(palette(state),'Answered & marked')
  state.marked = false
  assert.equal(palette(state),'Answered')
})

test('queue ignores early, blank and non-revision passes, retires, then reopens', () => {
  const ref = {id:'percentage-easy-001',topicKey:'q-0123456789abcdef',difficulty:'easy',sha256:'f'.repeat(64)}
  const t = Date.UTC(2026,0,1,10)
  const miss = {ref,mode:'mock',gradedAt:t,correct:false}
  let q = requeue(undefined,miss)
  assert.equal(q.dueAt,t+600000)
  const pass = {ref,mode:'revision',gradedAt:q.dueAt,correct:true}
  assert.equal(requeue(q,{...pass,gradedAt:t}),q)
  assert.equal(requeue(q,{...pass,correct:null}),q)
  assert.equal(requeue(q,{...pass,mode:'practice'}),q)
  assert.equal(requeue(q,{...pass,ref:{...ref,sha256:'1'.repeat(64)}}),q)
  for (const [i,day] of [2,5,12].entries()) {
    q = requeue(q,{...pass,gradedAt:q.dueAt})
    assert.equal(q.streak,i+1)
    assert.equal(q.dueAt,Date.UTC(2026,0,day,10,10))
  }
  assert.equal(requeue(q,{...miss,gradedAt:q.dueAt}).streak,0)
  const retired = requeue(q,{...pass,gradedAt:q.dueAt})
  assert.equal(retired,undefined)
  assert.equal(requeue(retired,{...miss,gradedAt:t+20*86400000}).streak,0)
})

test('quota allocation redistributes in order and blocks impossible totals', () => {
  assert.deepEqual(allocate([1,2,7],7),[1,2,4])
  assert.deepEqual(allocate([2,2,2],4),[2,1,1])
  assert.deepEqual(allocate([0,2,0],2),[0,2,0])
  assert.throws(() => allocate([2,2],5),RangeError)
  assert.throws(() => allocate([2],0),RangeError)
  assert.throws(() => allocate([100,100,100],201),RangeError)
})
