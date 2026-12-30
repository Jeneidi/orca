# A chat that keeps showing "working"

Build: main 9528d2d28a6 plus log lines (f0546a5141b4700d6b37a828058c07765625f49f), no fix in it. arm64 Mac.

A session: two terminals print numbered lines (20 and 1000 a second) and one prints without pause; one chat has answered, a second one's
agent is at work. The app quits and the same version is opened again. The chat is watched for up to 6 minutes from then. "calm" is the same
without the terminal that prints without pause. If the chat is still "working" after 6 minutes, that terminal is stopped, the chat is
watched one minute more, then it gets a message.

Stuck: all steps of the agent are done and the chat still says "working" 180 s after the app opened. "On main" is answered by how many
sessions get stuck.

What the log can prove, for each stuck chat, decided before any run:

- no answer: every retry's question to the terminal service ended "unknown" or took 3 s or more, and no reattach was tried;
- gave up: the reattach was tried 5 times, each failed, and the wait was then released with no later try;
- anything else is reported as it is, without a cause.

Rounds 51 to 58 flood, 51 to 54 calm. Round 0 tries the script. Nothing is left out.

Read: rounds 51 to 54 (52585019792). No chat got stuck: flood 0 of 4, calm 0 of 4. In 2 of 4 flood sessions the first reattach timed out
after 10 s and the first retry worked. In rounds 53 and 54 calm the script waited on, because it expected 297 steps and the agent made
296; both chats were done at 50 and 52 s. It now waits until no step is added for 10 s.

Rounds 55 to 58 run flood as planned, and also "storm": the same with three terminals that print without pause, because the stuck
sessions of the app test had more running than these. Storm says how the retries end when they keep failing, not how often users see it.

Read: rounds 55 to 58 (52590415641). Stuck: flood 0 of 4, storm 0 of 4. The first reattach timed out in 4 of 8; every first retry worked.

So the lighter script doesn't show it. Rounds 61 to 69 run the app test's own session (run.mjs, kind chatlog: this build closed and opened
again, as in the v1.4.326 control that got stuck). There the chat is watched for 180 s. The definitions above stay. If none of the nine
gets stuck, the answer is "not seen on today's main in 21 busy sessions", not "fixed".

Read: rounds 61 to 69 (52593965883). Stuck: 2 of 9 (64 and 68). In both, all 6 reattaches (the first and 5 retries) ended with "Request
relayAttach timed out after 10000ms"; the service answered every question with "kept" within 103 ms. The step that waits is the first
part of the reattach: it waits for a drain of the stream that the terminals keep at 128 KB. After the terminal had stopped, a restart
attached at once. "Gave up" is not fully recorded: the sessions ended before the next question, at which the code would have let go.

Fix under test (cc2a6fd7508ac303f371004325dddd4092dca7cf, version ...0103): the service waits for the drain only after 64 KB of the chat's own data; the app goes on trying
every 15 s at most while the service still has the agent. Same session as before, 9 rounds each, arm64, written before the run:

- chatfix, rounds 71 to 79, this build closed and opened again. PASS: no chat stuck, no reattach timed out, every step that passes
  without the fix passes.
- chatmix, rounds 71 to 79, the build without the fix updated to it while the old service stays. The app's part alone can't end the
  wait beside such a terminal. PASS: no chat is given up: either it attaches within the 180 s, or the retries go on, at most 30 s
  apart, and it attaches within 30 s after that terminal stopped.

Read: rounds 71 to 79 (52605884026). No chat got stuck and every step passed in all 18 sessions. chatmix: PASS. chatfix: NOT PASSED: one
reattach timed out in round 77 and one in round 79 (the first retry worked in both). A replay over 64 KB still waited for one full drain.

Second fix (4903bed1a69a4c554ece469657b5aba578de7b8f, version ...0104): the wait now also ends when the chat's own data has left the
stream. chatfix again, rounds 81 to 89, same session and same rule, written before the run. The app's part didn't change, so chatmix
isn't repeated.

Read: rounds 81 to 89 (52622534630). chatfix: PASS. No chat stuck, no reattach timed out, every step passed in all 9 sessions.

Third version (1a02e4e6c343aef056a8580837eadc481736eafa, version ...0105, on main 3c39d509904). Service: waits after 32 KB instead of 64 KB; a local comparison
had shown that 64 KB lets each chat put two pieces in the stream, which doubled the longest gap of other terminals with 50 chats. App: only
a timed-out reattach is tried without end, any other failure still counts to 5. Both parts changed, so both are run again. Written before
the run, one arm64 Mac:

- chatfix, rounds 91 to 99: the same rule as before.
- chatmix (old service, new app), rounds 91 to 99: the same rule as before.
- chatold (new service, old app without the fix), rounds 91 to 99: the same rule as chatfix.

Rounds 91 to 99 (52632903921) were cancelled by hand before their end, because the code changed; they are not read and count for nothing.

Final version (3c5987f425d04f199a1d10521d35f912c30dcde2, version ...0108, on main de4e48f060c). Service: no empty write; the wait ends when the
socket has passed on the chat's own last piece. App: a chat whose attach timed out at launch already stands behind the others in its first
retry. Written before the run, one arm64 Mac, rounds 121 to 129, all three with the rules above unchanged: chatfix; chatmix (old service, new
app); chatold (new service, old app without the fix, same rule as chatfix).

## Server

`server.mjs`, ubuntu x64: a real server without a window (orcad), its own terminal service, three terminals that print without pause, one chat
that has answered and one whose agent is at work. The server is stopped and started again. fix: 4dead467816 twice; main: de4e48f060c twice;
oldservice: main, then fix; newservice: fix, then main. Three rounds each, for the Bun server and for the Node server. Written before the CI run,
after tries on a local machine (Bun, all four kinds; no attach timed out there, on main either).

PASS for a session: the same service process runs before and after; the three terminals go on printing; the chat is done within 180 s; no
relayAttach timed out; no step of the agent is missing in the chat; a message sent afterwards is answered. The fix passes if all sessions of
fix, oldservice and newservice pass. main is there to compare. Where main never times out, this shows only that the fix does no harm there.

Read: run 52642123959. Node server: PASS, 3 of 3 for fix, oldservice and newservice; main 3 of 3 too, so this shows no harm and not the cure. The
Bun server was not built (a helper was missing in the build step), so it is run again under the same rule.

Rounds 121 to 129 were started twice: 52644629925 was cancelled by hand in its first minutes and is not read.

Why runs ended early: 52632903921 (rounds 91 to 99) and 52644629925 (first start of 121 to 129) were cancelled by their author because the code
or the plan had changed. Nothing of either was read. 52648615600 is the restart with all 27 sessions and the same rule.

Read: rounds 121 to 129 (52648615600), from the recorded sessions, all 27 complete with all 25 steps passed. chatfix: PASS, no chat stuck, no reattach
timed out (slowest 0.9 s). chatold: PASS, the same (slowest 2.0 s). chatmix: PASS, no chat given up; 10 reattaches timed out in 3 of 9 sessions
(124, 126, 128) and every chat attached at the first or second retry. No terminal line was lost or repeated. The script doesn't check the
agent's steps for gaps on the Mac; the server and relay tests do.

Read: Bun server (52648615630): PASS, 3 of 3 for fix, oldservice and newservice, no step missing; main 3 of 3 too, so no harm shown, not the cure.

Retry timing changed (a7ab5717b42, two review findings): the first timeout after a long backoff brings the next check to at most 15 s, and the
15 s limit holds only while the service still answers "kept". Only the app's retries changed, so only the combination that depends on them is
repeated: chatmix, rounds 131 to 139, arm64, build 43972c4f877c0d7a2bada4995a9f0f5ae808c9ee (that commit plus log lines, version ...0111). Written before the run, rule unchanged:
PASS if no chat is given up: either it attaches within the 180 s, or the retries go on, at most 30 s apart, and it attaches within 30 s after that
terminal stopped; every step passes. Added, stricter: if no reattach times out in any of the nine, the run did not test the retries and counts as
NOT PROVEN.

52669537932 was cancelled by hand while it still built its app, because the PR's head changed (ab912a31f2f: a reattach that finds the chat busy no longer
clears the 15 s limit). No session ran and nothing was judged. Rounds 131 to 139 are run on the new head, build 407efc37899f53cd99aa48ae34baadd2900b87da (version ...0112), under the same
rule, with the stricter addition above. Written before the run.

Read: rounds 131 to 139 (52671764854), judged once from the recorded sessions: chatmix PASS. All 9 records complete, all 25 steps passed in each. 16
attaches timed out in 3 sessions (134, 135, 136), so the retries were tested; the six chats attached at the second or third retry, 20 to 37 s after the
first timeout. No chat was given up, no terminal line was lost or repeated. The 15 s limit took effect in 134 and 136 (15.00 to 15.01 s between checks,
16 s without it). A first timeout after a long backoff, a busy chat and a service that stops answering did not occur; only the fake clock covers them.
