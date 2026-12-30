# Data waiting in the socket beside one chat, Linux x64, Node 24: main against the fix, second measurement

Written before the run. It replaces only the check "normal 1 5 5 socket KB" of ../relay/RULE.md. The first verdict (run 52648615599: NOT PASSED,
251 KB in 1 of 15 runs) stays on record beside the new one. The old check compared the largest of 15 values, so one rare peak decided it.

Same two bundles as in that run (main de4e48f060c, fix 4dead467816; the PR's commit f3ca0de556c is the same patch). One chat, a 5 MB replay, a
terminal that prints without pause: `normal 1 5 5`. 6 runners (ubuntu-24.04), 320 runs of each version on each, main and fix in turn with the
order swapped every time: 1,920 runs of each. "Over" means more than 226 KB waiting at the highest moment of a run.

PASS needs all of these:

1. How often. The upper end of the two-sided 95 % interval (Newcombe) for the share of runs over, fix minus main, is at most 5 percentage points;
   at most 3 if main itself is over in less than 8 % of its runs.
2. How big, over all runs: the largest peak of the fix is at most main's largest + 8 KB (two records of 4 KB). If main is never over, the limit is
   226 + 8 KB. Skipped only if the fix is never over.
3. How big, among the runs that are over: for the mean and for the 95th percentile, the upper end of the two-sided 95 % interval of fix minus
   main (10,000 resamples within each runner, fixed seed) is at most 8 KB. If either version has fewer than 20 such runs, only 2 applies. Taken
   among these runs only, so rare peaks can't grow unseen behind a similar count.
4. Every run gives a number, the chat attaches and no line is missing, repeated or out of order.
5. The other 12 checks of ../relay/all.mjs, unchanged, run once more on Linux x64 with Node, all pass. That script also prints the old 13th check;
   it is shown, not judged.

At least 4 runners must finish all their runs. A runner that GitHub loses is left out and named; its runs so far are not used in 1 to 3. The
numbers of each runner are shown, not judged alone.

Size. size.mjs draws from main's 40 local runs of the diagnosis (11 over). A copy of main passed 95 % of 400 tries at that rate (27.5 % over), 99.5 %
at 3.3 %, 94.5 % at 7 %, 98 % at 9 %. Weak spot: 86 % if half of the runs were over. A version that is over 5 points more often (27.5 to 32.5 %)
passed 2 %, 3 points more often (3.3 to 6.3 %) 2.5 %, and one with peaks 12 KB bigger 0 %. The local runs are used for this only.

One run, judged once by judge.mjs. If it fails, the PR does not merge as it is.

Read: run 52666292000, judged once from the recorded values: PASS. 6 of 6 runners complete, 1,920 runs of each version. Over: main 52 (2.71 %), fix 57
(2.97 %), difference 0.26 points, 95 % interval -0.80 to 1.33, limit 3. Largest 255 and 255 KB. Mean of the peaks 253.8 and 254.0 KB (upper bound
0.77), 95th percentile 255 and 255 (upper bound 0), limits 8. No bad run; the other 12 checks passed.
