// Local, zero-deploy test for the swim day type ('zwemmen') in the morning
// card's day facts and the coach-chat week plan (never part of a deploy
// payload). Like fotoRegel.test.ts it imports index.ts, so it needs dummy env
// values and lets Deno.serve bind:
//
//   SUPABASE_URL=http://localhost:1 SUPABASE_ANON_KEY=dummy SUPABASE_SERVICE_ROLE_KEY=dummy \
//     deno test --allow-env --allow-net supabase/functions/morning-checkin/zwemmen.test.ts

import { assert, assertEquals } from 'jsr:@std/assert'
import { dayLabel } from './index.ts'
import { formatWeekPlan } from '../coach-chat/prompt.ts'
import { ZWEMMEN_OMSCHRIJVING } from '../_shared/today.ts'

Deno.test('dayLabel: zwemmen is a moderate-cardio day, never a rest day', () => {
  const label = dayLabel({ dayType: 'zwemmen', naam: null })
  assertEquals(label, `zwemdag — ${ZWEMMEN_OMSCHRIJVING}`)
  assert(label.includes('geen krachtprikkel'))
  assert(label.includes('geen rustdag'))
  assert(!/^rustdag/.test(label))
  // "Vandaag is een …" reads as a sentence, not "een onbekend".
  assertEquals(`Vandaag is een ${label}.`, 'Vandaag is een zwemdag — gematigde cardio (banen zwemmen), geen krachtprikkel — geen rustdag.')
})

Deno.test('dayLabel: existing day types unchanged', () => {
  assertEquals(dayLabel({ dayType: 'boksen', naam: null }), 'Boksen')
  assertEquals(dayLabel({ dayType: 'rust', naam: 'Vrije dag' }), 'rustdag (Vrije dag)')
  assertEquals(dayLabel({ dayType: 'power_hour', naam: null }), 'Power Hour')
  assertEquals(dayLabel({ dayType: 'iets_anders', naam: null }), 'onbekend')
})

Deno.test('formatWeekPlan: zwemmen gets a described label instead of the raw key', () => {
  const text = formatWeekPlan([
    { weekday: 3, label: 'Wo', isToday: true, dayType: 'zwemmen', naam: null, completed: null },
    { weekday: 6, label: 'Za', isToday: false, dayType: 'boksen', naam: null, completed: null },
  ])
  assertEquals(text, `- Wo: Zwemmen (${ZWEMMEN_OMSCHRIJVING}) ← VANDAAG\n- Za: Boksen`)
  // No duration/distance reaches the coach: the line holds only the day type.
  assert(!/\d+\s*(min|m\b|km)/.test(text))
})
