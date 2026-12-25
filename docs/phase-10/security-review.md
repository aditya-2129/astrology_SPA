# Phase 10 | Security review

25 December 2026. An independent AI reviewer, who had not written the code, read the whole change against [the plan](implementation-plan.md) and tried to break it with small throwaway programs, simulated answers and a stand-in for the network. The writer fixed the findings, and the reviewer then tried to break the fixes. No real request was sent before both rounds were finished.

**Result: no high finding, three medium and fourteen low. All 17 are fixed. No high or medium finding is open.** The limit of 55 requests held in everything the reviewer tried, and so did the limits for each model.

## First round

| ID  | Severity | Defect                                                                                                                                                             | Fix and test                                                                                                                         |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| M1  | Medium   | The checks compared words as a set. A contradiction made of allowed words passed next to the full text ("It is a verdict."), and words such as "weak" could vanish | Every word of a statement has to occur exactly as often as before. `writing.test.ts` holds the reviewer's examples in both languages |
| M2  | Medium   | Some signs of a paid account, such as a "paid tier" or a "spending cap", counted as a used-up quota. The other provider went on                                    | They stop both providers for good. `writing-senders.test.ts`                                                                         |
| M3  | Medium   | A 402 whose text never ended counted as lost, and sending went on                                                                                                  | The status decides before the text is read                                                                                           |
| L1  | Low      | A file error in one provider let the other one go on without the lock                                                                                              | Any error stops both, and the lock stays until both have ended. `writing-runs.test.ts`                                               |
| L2  | Low      | The look at the account after the first request could be claimed before there was a request                                                                        | The first request must have been answered in an earlier run                                                                          |
| L3  | Low      | A used-up quota lost its line for good                                                                                                                             | One more try from the reserve after the pause                                                                                        |
| L4  | Low      | Two runs could both take over the lock of a broken run                                                                                                             | Nothing takes it over. A person has to look                                                                                          |
| L5  | Low      | A pause file or a limit header that could not be read was ignored                                                                                                  | Not readable means paused, or stopped                                                                                                |
| L6  | Low      | Planted mistakes were free text from the caller. Some ways to write a time were not found                                                                          | Only the fixed file counts. More forms are found, and the sender looks once more                                                     |

## Second round, about the fixes

| ID  | Severity | Defect                                                                                   | Fix and test                                                                                |
| --- | -------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| N1  | Low      | A stop could be lost when the first of two files could not be written                    | Both are tried. If neither can be written, the lock stays and refuses every later run       |
| N2  | Low      | A 429 whose text never ended counted as lost                                             | After five seconds the status alone decides                                                 |
| N3  | Low      | Our own "house of spending", quoted in an error, would have counted as a sign of billing | Only "spend limit" and "spending cap" count, and the quoted answer of the model is left out |
| N4  | Low      | A full stop that becomes a question mark was not noticed                                 | Question marks, quotation marks and the like must stay the same                             |
| N5  | Low      | A lost "भी" (also, even) was not noticed                                                 | It may not get less, and at most as many are added as the statement has sentences           |

## Third round, about those fixes and one later change

The later change: a provider that was down may be asked again in a later run, from the reserve only. The reviewer looked at all of this **after** the 31 real requests, and before the merge. All of it held: 150 more random series stayed within every limit, and after a sign of billing the next run sent nothing in all 18 combinations of file errors. One low finding came up:

| ID  | Severity | Defect                                                                                                      | Fix and test                                                                                          |
| --- | -------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| P1  | Low      | A refusal that spoke of a paid account and then hung counted as a used-up quota. The other provider went on | What has arrived so far is judged, also when the rest breaks off or is too long. Tested by the writer |

## Fourth round, about Gemini Helium

Helium was added after the merge of the first part, and the time limit went from 60 to 180 seconds. The reviewer looked at it while the last requests were running. All 55 places belong to exactly one model, 250 random older states never led to more than 55 requests, no place was used twice, and nothing went to 3.8 Flash. The longer wait weakens nothing: a request that is already waiting cannot be called back, as before.

| ID  | Severity | Defect                                                                       | Fix                                                                    |
| --- | -------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| H1  | Low      | No test went on from the places used under the old numbers                   | Added, and one for Helium's address. `writing-runs`, `writing-senders` |
| H2  | Low      | The records did not say where Helium's free tier was seen, nor the new split | Written down in the plan, the verification and the code                |

## Held up

- **Cost:** places that only one run can take, damaged place files, crashes after a place was taken, lowered settings, the closed list of models, paid service levels, a Groq limit above 100 a day. 60 random series of 25 runs with faults never passed a limit.
- **Keys:** nothing in errors, output or saved answers. Redirects are not followed.
- **Answers:** extra fields, hidden characters, mixed writing, very long sentences. Simulated and real answers have folders of their own.
- **Import locks:** the website, the Functions and the other packages cannot reach the workshop. The reviewer read the checks of the finished build and the Function bundles; the writer ran them.
- **Admin:** the server refuses "on" for every scope. Nothing else turns the switch on, and no code acts on it.

## What remains

- The same words of one statement in another order pass the checks. Another user folder on the computer, or deleting the places by hand, would give 55 new places. A name or an age cannot be found by a pattern: only the builder and the import locks keep them out.
- That a request costs nothing rests on what the account pages show.
