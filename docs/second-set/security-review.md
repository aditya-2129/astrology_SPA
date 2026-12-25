# Second set | Security review

An independent AI agent that did not write the code reviewed `second-set/rules` on 25 December 2026. It changed nothing, sent no request and did not open `.env.local`. **No high finding, one medium, six low, two notes.**

| #   | Finding                                                                                           | Weight | What was done                                                                                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The reading by Groq counted as complete although texts had changed after it                       | Medium | `content/writing/second-set-read.json` holds the checksum of the words that were read, for each text. A live run and `--results` name what is unread, and end with an error                                                         |
| 2   | When opposite results emptied a chapter, nothing said so (152 of 5,000 charts)                    | Low    | The sentence then stands below the table of houses. The trail says "cancelled". A release with only a part of the later sentences is refused                                                                                        |
| 3   | For Rahu and Ketu our source names no enemies, and the rule took that as "no enemy"               | Low    | **Kept on purpose, and now said in the description of the rule.** Phaladeepika 20.28 holds back only between enemies, and no enmity is named for them. Leaving them out would silence more than half of the helpful shorter periods |
| 4   | The limit on work for one report did not count shorter periods                                    | Low    | They are counted, and one rule looks at 20 at most. Five years hold about ten                                                                                                                                                       |
| 5   | A larger release was read with up to 28 requests at once. Appwrite has dropped connections before | Low    | Six at a time. A test saves and reads a release of more than 20 parts                                                                                                                                                               |
| 6   | A sign of billing in one list of requests did not stop the other                                  | Low    | A stop or a run in one list refuses the other                                                                                                                                                                                       |
| 7   | The five-year chapter did not say that a period could not be checked                              | Low    | It says so, and the trail names the periods                                                                                                                                                                                         |
| 8   | Two rules could call the same shorter period easy and difficult. No present rule does             | Note   | Such a release is refused                                                                                                                                                                                                           |
| 9   | If a whole group of texts falls away, the list can block itself                                   | Note   | Accepted. It then sends nothing, which is the safe side                                                                                                                                                                             |

**Found sound:** 60 runs with bad answers sent exactly 40 requests and never more. One model and one address only. Nothing personal and no key in requests, answers, places or errors. Damaged rules and texts are refused. 6,000 charts with missing or uncertain findings gave no wrong certainty. The same birth gives the same report. The import can never approve or publish.

**Not checked by the review:** the Sanskrit and the wording (other agents did that), and behaviour on Appwrite before the [run there](verification.md#appwrite).

## Second look at the fixes

The same agent looked at the fixes in several rounds. **No high or medium finding is open.**

- **Finding 1 is closed.** The agent first doubted 19 entries of the record, because their words of that moment were in no commit. The requests were then rebuilt from saved files, and all 19 fit their saved checksums. The agent repeated this with its own check: 148 of 148 entries rest on a real answer.
- **Found in the fixes, and fixed too:**
  - The Appwrite script did not refuse while texts were unread (low).
  - A release with the places of house lords could lack the sentence about cancelled results, or keep working after that sentence was withdrawn (low).
  - The window for withdrawing did not warn that orders stop without that sentence (low).
  - The trail did not name shorter periods on a border, and the Appwrite script could not remove the rows of a broken run (notes).
- **Found by our own test after that:** the reading tool broke the rule about which files may reach an AI provider. The list and the record are now in a file that cannot send. Exactly two commands may send, each with its approved list.

## Open

- No person has read the texts. Only AI did.
- The AI that wrote, checked and reviewed is of the same maker, except for Groq's model, which compares only English with Hindi.
