# GOLDEN: expected results computed from programs.json

Computed on 2026-12-28 by running the built worker.js tools locally
against the actual dataset (84 programs, 50 states plus DC, plus one
nationwide program) before deploy. Every payload must also carry the
notice: "Program information only, not lending or financial advice.
Verify current terms with the program administrator."

## Case 1: CA first time buyer, FHA
match_dpa {state: CA, household_income: 90000, home_price: 600000,
first_time_buyer: true, property_type: single-family, loan_type: FHA}
Expected: count 6. Top match: us-chenoa-fund (Chenoa Fund, forgivable
loan, nationwide, no first time buyer or income rule published).
Other matches: ca-calhfa-myhome, ca-sf-dalp, ca-la-lipa (income 90000
is under its published $133,250 household of 4 limit and price 600000
is under its $956,465 limit), ca-orange-map, ca-sd-fthb.
Excluded: ca-calhfa-dream-for-all is closed for 2026 and must not
match; excluded_not_offered_count is 1.

## Case 2: TX first time buyer
match_dpa {state: TX, household_income: 70000, home_price: 350000,
first_time_buyer: true, property_type: single-family}
Expected: count 7. Matches include tx-tdhca-my-first-texas-home and
us-chenoa-fund, plus tx-el-paso-welcome-home, tx-san-antonio-hip80,
tx-san-antonio-hip120, tx-fort-worth-hap, tx-austin-dpa.
Excluded: tx-dallas-hap, because the $350,000 price is over its
published $342,000 home price limit.

## Case 3: honest empty result
match_dpa {state: KS, first_time_buyer: false, loan_type: conventional}
Expected: count 0 and an honest empty verdict. The only Kansas program
(ks-khrc-first-time) requires a first time buyer, and the nationwide
Chenoa Fund pairs only with an FHA first mortgage, so nothing matches.
The verdict must say no program satisfied every published rule that
could be checked, not invent a match.

## Case 4: FL first time buyer, FHA, price and income filters bite
match_dpa {state: FL, household_income: 50000, home_price: 300000,
first_time_buyer: true, property_type: single-family, loan_type: FHA}
Expected: count 7, including fl-hometown-heroes, fl-florida-assist,
fl-hlp-second, fl-st-petersburg-dpa, fl-tampa-dare-to-own,
fl-miami-dade-dpa and us-chenoa-fund.
Excluded: fl-hillsborough-first-dpa, because the $300,000 price is
over its published $253,809 home price limit.

## Case 5: stacking conflict from published notes
stacking_check {program_ids: [co-chfa-grant, co-chfa-second-mortgage]}
Expected: verdict CONFLICT. CHFA publishes that borrowers can use
either the grant or the second mortgage loan with a CHFA first
mortgage, not both.

## Case 6: stacking unknown, never guessed
stacking_check {program_ids: [ca-calhfa-myhome, fl-florida-assist]}
Expected: verdict UNKNOWN. Neither program published stacking notes
that name the other, so the tool must not guess.

## Case 7: stacking compatible from a published note
stacking_check {program_ids: [ia-ifa-military, ia-ifa-firsthome-plus]}
Expected: verdict COMPATIBLE. IFA publishes that the Military
Homeownership Assistance Program can be combined with FirstHome.

## Case 8: search and detail
search_programs {state: NY, assistance_type: forgivable loan}
Expected: count 4 (ny-nyc-homefirst, ny-yonkers-own-in-yonkers,
ny-sonyma-dpal, us-chenoa-fund).
program_detail {program_id: us-chenoa-fund}
Expected: full record for Chenoa Fund, CBC Mortgage Agency, minimum
credit score 600, first_time_buyer_required false, source_url present.

## Case 9: stats
dpa_stats {}
Expected: total_programs 84, states_covered 51 jurisdictions in the
by_state map including DC (50 states plus DC, with US as the nationwide
key), and 2 not offered programs listed (ca-calhfa-dream-for-all
closed, wi-wheda-capital-access paused).
