---
name: localize-response
description: Use when an already verified answer must be presented in Telugu, Hindi or English text or voice, keeping every number, unit, date, status, negation and citation exactly as verified and adding no new fact.
metadata:
  kind: production
  version: 0.1.0
  reviewer: pending-human-review
  tests:
    - tests/unit/test_f09_conversation.py
    - tests/unit/test_scheme_eligibility.py
    - tests/unit/test_p08_preferences.py
  tools:
    - get_preferences
---

# localize-response

Guides the A14 presentation step. It rewrites verified results; it never creates, repairs or reinterprets facts. Parity checks and A15 are typed code.

## Activation

Use after another skill produced a verified result and the farmer's language is not the language of that result, or when voice or low-literacy phrasing is wanted. Do not use to answer a question, convert a figure, or add advice.

## Inputs

- The verified result: values, units, dates, status labels, negations, citation ids and uncertainty, as structured fields.
- Target language from `get_preferences` (response language, weight unit, area unit), only if the farmer consented to preferences; otherwise the language of the farmer's message.

## Outputs

- Telugu, Hindi or English text with every protected field unchanged, plus the same citation ids.
- A parity result: every number and unit found in the source also appears in the translation.

## Allowed tools

`get_preferences` (read only). No other tool, no web, no lookup of new facts.

## Steps

1. Take the structured result as the single source. Do not read earlier chat as a source of numbers.
2. Choose language: stored preference, else the language the farmer wrote in (romanised Telugu or Hindi counts). If unsure, ask once.
3. Use the farmer's preferred units for display only through the verified unit table; do not do your own conversion. If a conversion is needed and absent, keep the original unit and ask.
4. Translate sentence by sentence. Keep digits, decimal marks, currency (INR, rupees), dates, units (kg, quintal, acre, cent, gunta) and status words (UNKNOWN, LIKELY_ELIGIBLE_BY_RULES and the like) as in the source or the approved localized label.
5. Preserve negation and tense: "not eligible" stays not eligible; "I spent" is not "I will spend". Keep uncertainty words (estimate, interval, unknown).
6. Carry citations along unchanged. Do not rephrase a citation into a claim.
7. Run the parity check on your own draft: every number and unit must match, and nothing may be unparsed. A number that cannot be parsed (for example an ambiguous "1,5") makes the check fail, not pass.
8. On failure, retry once, then fall back to the approved template text. Do not send the failed text.

## Invariants

- No new facts, no softening of a warning, no omission of a restriction.
- Quantity, price, unit and negation are exact. "One bag" without a verified package weight is not turned into kg.
- Personal data stays on local models; nothing identifying goes to a remote provider.
- Colloquial or dialect wording is allowed only when meaning is identical; otherwise use plain standard words.
- Voice output reads digits and units in full, with the same content as the text.

## Abort and escalation

If the language is unsupported, the source is missing a field, or parity fails twice, send the verified source with a plain-language note, or route to human review. Do not guess.

## Activation examples

Positive:
- "Telugu lo cheppu, ee margin entha ani" (after a verified margin result)
- "iska jawab Hindi me bolke sunao, meri padhai kam hai"
- "pls explain in telugu, 2.5 quintal ki 1800 ani"
- "scheme result english lo kakunda Telugu lo ivvandi"

Negative:
- "Telugu lo nenu entha kharchu chesanu?" (a spending question; compare-margin answers it first, near-collision)
- "Is 15 bags ka matlab kya hai" (unit clarification; ask for package weight)
- "Mere phone number ko translate karke bhej do" (no PII to remote models; not a presentation task)
