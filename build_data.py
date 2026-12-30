#!/usr/bin/env python3
"""Build programs.json from curated, source checked records.
Every numeric field is either taken from a fetched public source listed
in SOURCES.md or is null. No invented figures."""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
DPA = "https://dpafinder.org/states/{}/"
SLC = "https://simplifiedloancalc.com/down-payment-assistance-by-state.html"
FTHB = "https://fthbpros.com/down-payment-assistance/"
V = "2026-12-28"
SF = ["single-family"]; SFC = ["single-family", "condo"]; SFCT = ["single-family", "condo", "townhome"]

def P(id, name, admin, state, scope, atype, max_text, src, max_num=None, max_pct=None,
      inc_text=None, inc_num=None, price_num=None, ftb=None, credit=None, props=None,
      loans=None, stacking=None, conflicts=None, compat=None, status="offered"):
    return {
        "id": id, "name": name, "administrator": admin, "state": state, "scope": scope,
        "assistance_type": atype, "max_assistance": max_text,
        "max_assistance_amount": max_num, "max_assistance_percent": max_pct,
        "income_limit": inc_text, "income_limit_amount": inc_num,
        "home_price_limit": price_num, "first_time_buyer_required": ftb,
        "min_credit_score": credit, "property_types": props if props is not None else [],
        "owner_occupied_required": True,
        "loan_types": loans or [], "stacking_notes": stacking,
        "conflicts_with": conflicts or [], "compatible_with": compat or [],
        "status": status, "source_url": src, "last_verified": V,
    }

CA = DPA.format("ca"); TX = DPA.format("tx"); CO = DPA.format("co"); DC = DPA.format("dc")
FL = DPA.format("fl"); NY = DPA.format("ny")
INC_COUNTY = "Income limits apply and vary by county and household size; see program page"

programs = [
 # California (dpafinder CA page, checked against CalHFA official pages)
 P("ca-calhfa-myhome","CalHFA MyHome Assistance Program","California Housing Finance Agency (CalHFA)","CA","statewide","deferred loan","Up to 3.5% of the purchase price or appraised value with a CalHFA FHA first mortgage, or up to 3% with a CalHFA conventional, VA or USDA first mortgage, whichever is less",CA,max_pct=3.5,inc_text=INC_COUNTY,ftb=True,props=SF,loans=["FHA","conventional","VA","USDA"],stacking="May only be used with a CalHFA first mortgage. Homebuyer education and counseling required.",conflicts=["ca-calhfa-dream-for-all"]),
 P("ca-calhfa-dream-for-all","California Dream For All Shared Appreciation Loan","California Housing Finance Agency (CalHFA)","CA","statewide","deferred loan","Up to 20% of the purchase price, not to exceed $150,000",CA,max_num=150000,max_pct=20,inc_text=INC_COUNTY,ftb=True,props=SF,loans=["conventional"],stacking="Shared appreciation loan for first generation homebuyers, used with the Dream For All Conventional first mortgage. Repay the original loan plus a share of appreciation on sale, transfer or payoff.",conflicts=["ca-calhfa-myhome"],status="closed (2026 application portal closed March 16, 2026; no new applications)"),
 P("ca-sf-dalp","Downpayment Assistance Loan Program (DALP)","City and County of San Francisco","CA","San Francisco","deferred loan","Up to $500,000",CA,max_num=500000,ftb=True,props=SF,stacking="Local San Francisco program. Local programs can often be combined with statewide assistance; ask the program administrator."),
 P("ca-la-lipa","Low Income Purchase Assistance (LIPA)","City of Los Angeles","CA","Los Angeles","deferred loan","Up to $161,000",CA,max_num=161000,inc_text="Up to 80% of AMI; $133,250 or less for a household of 4 (2026 limits)",inc_num=133250,price_num=956465,ftb=True,credit=660,props=SF),
 P("ca-orange-map","Mortgage Assistance Program (MAP)","Orange County","CA","Orange County","deferred loan","Up to $120,000 at 80% AMI, or $80,000 at 120% AMI",CA,max_num=120000,inc_text="$148,850 at 80% AMI or $166,300 at 120% AMI for a household of 4",inc_num=148850,ftb=True,props=SF),
 P("ca-sd-fthb","First-Time Homebuyer Programs","City of San Diego","CA","San Diego","deferred loan",None,CA,ftb=True,props=SF,stacking="Class and pre purchase counseling required."),
 # Texas (dpafinder TX page, checked against TDHCA official matrix)
 P("tx-tdhca-my-first-texas-home","My First Texas Home","Texas Department of Housing and Community Affairs (TDHCA)","TX","statewide","deferred loan","2% to 5% of the total loan amount, subject to availability",TX,max_pct=5,inc_text=INC_COUNTY,ftb=True,credit=620,props=["single-family","condo","townhome","manufactured"],loans=["FHA","VA","USDA"],stacking="0% interest second lien offered as a 30 year deferred repayable loan or a 3 year deferred forgivable loan, used with a TDHCA first mortgage. First time buyer rule waived for qualified veterans and in Qualified Targeted Census Tracts."),
 P("tx-san-antonio-hip80","Homeownership Incentive Program HIP 80","City of San Antonio","TX","San Antonio","forgivable loan","$1,000 to $30,000",TX,max_num=30000,stacking="0% forgivable loan."),
 P("tx-san-antonio-hip120","Homeownership Incentive Program HIP 120","City of San Antonio","TX","San Antonio","forgivable loan","$1,000 to $15,000",TX,max_num=15000),
 P("tx-fort-worth-hap","Homebuyer Assistance Program","City of Fort Worth","TX","Fort Worth","forgivable loan","Up to $25,000",TX,max_num=25000,stacking="Forgiven after living in the home 10 years; up to $14,999 forgiven after five years."),
 P("tx-el-paso-welcome-home","Welcome Home Program","City of El Paso","TX","El Paso","grant","Up to 5% of the purchase price",TX,max_pct=5),
 P("tx-dallas-hap","Homebuyer Assistance Program","City of Dallas","TX","Dallas","deferred loan","Up to $60,000 in High Opportunity Areas and up to $50,000 elsewhere",TX,max_num=60000,inc_text="At or below 80% of AMI",price_num=342000,ftb=True,props=SF),
 P("tx-austin-dpa","Down Payment Assistance Program","City of Austin","TX","Austin","deferred loan","Up to $88,000 or 20% of the sales price",TX,max_num=88000,max_pct=20,price_num=440000,ftb=True,props=SF),
 # Colorado (dpafinder CO page, checked against CHFA official page)
 P("co-chfa-grant","CHFA Down Payment Assistance Grant","Colorado Housing and Finance Authority (CHFA)","CO","statewide","grant","Up to the lesser of $25,000 or 3% of the first mortgage",CO,max_num=25000,max_pct=3,inc_text=INC_COUNTY,ftb=False,credit=620,props=SF,stacking="Must pair with a CHFA first mortgage. CHFA states borrowers can use either the Down Payment Assistance Grant or the Down Payment Assistance Second Mortgage Loan, not both. Higher first mortgage interest rates apply. $1,000 minimum borrower contribution.",conflicts=["co-chfa-second-mortgage"]),
 P("co-chfa-second-mortgage","CHFA Down Payment Assistance Second Mortgage Loan","Colorado Housing and Finance Authority (CHFA)","CO","statewide","deferred loan","Up to the lesser of $25,000 or 4% of the first mortgage",CO,max_num=25000,max_pct=4,inc_text=INC_COUNTY,ftb=False,credit=620,props=SF,stacking="Must pair with a CHFA first mortgage. CHFA states borrowers can use either the Down Payment Assistance Grant or the Down Payment Assistance Second Mortgage Loan, not both. Repayment deferred until payoff of the first mortgage, sale, refinance, or the home is no longer the primary residence.",conflicts=["co-chfa-grant"]),
 # District of Columbia
 P("dc-dhcd-hpap","Home Purchase Assistance Program (HPAP)","DC Department of Housing and Community Development (DHCD)","DC","districtwide","deferred loan","Up to $202,000 in gap financing plus up to $4,000 in closing cost assistance (per the July 2026 HPAP table)",DC,max_num=202000,inc_text="Assistance amounts depend on income, household size and assets; repayment terms differ below 80% of AMI versus 80% to 110% of MFI",props=SFC,stacking="Interest free loan subordinate to a private first trust mortgage. HPAP does not accept seller backed mortgage financing. For borrowers below 80% of AMI the loan is deferred until sale, refinance for equity, or the home is no longer the primary residence."),
 # Florida (dpafinder FL page, checked against Florida Housing official pages)
 P("fl-florida-assist","Florida Assist (FL Assist)","Florida Housing Finance Corporation","FL","statewide","deferred loan","Up to $10,000",FL,max_num=10000,credit=640,props=SF,stacking="0% non amortizing deferred second mortgage, due on sale, transfer, refinance, payoff of the first mortgage or move out. Only with a Florida Housing first mortgage."),
 P("fl-hlp-second","Florida Homeownership Loan Program (FL HLP) Second Mortgage","Florida Housing Finance Corporation","FL","statewide","amortizing second","$12,500",FL,max_num=12500,credit=640,props=SF,stacking="3% fully amortizing 30 year second mortgage with a monthly payment. Only with a Florida Housing first mortgage."),
 P("fl-hometown-heroes","Florida Hometown Heroes","Florida Housing Finance Corporation","FL","statewide","deferred loan","5% of the first mortgage, minimum $10,000, maximum $35,000",FL,max_num=35000,max_pct=5,ftb=True,props=SF,loans=["FHA","VA","USDA","conventional"],stacking="For first time, income qualified buyers employed full time by a Florida based employer in eligible fields, plus servicemembers and veterans. 0% non amortizing 30 year deferred second mortgage; the official page states the loan is not forgivable."),
 P("fl-tampa-dare-to-own","Dare to Own the Dream","City of Tampa","FL","Tampa","forgivable loan","Up to $50,000, based on income",FL,max_num=50000,inc_text="50.01% to 140% of AMI (below 50% is not eligible)",price_num=450000,ftb=True,credit=600,props=SF),
 P("fl-miami-dade-dpa","Homebuyer Down Payment Assistance Program","Miami-Dade County","FL","Miami-Dade County","deferred loan","Up to $35,000",FL,max_num=35000,inc_text="Under $136,500 for a household of four (see county chart for other sizes)",inc_num=136500,ftb=True,props=SF),
 P("fl-hillsborough-first-dpa","Hillsborough First DPA","Hillsborough County","FL","Hillsborough County","forgivable loan","Up to $15,000",FL,max_num=15000,inc_text="$59,800 for 1 to 2 people, or $68,770 for 3 or more people",inc_num=59800,price_num=253809,ftb=True,credit=640,props=SF),
 P("fl-st-petersburg-dpa","Housing Down Payment Assistance Program","City of St. Petersburg","FL","St. Petersburg","forgivable loan","20% of the sales price plus $5,000 for closing costs, up to $75,000",FL,max_num=75000,max_pct=20,inc_text="Up to 140% of area median income (funding above 80% is limited)",price_num=544233,ftb=True,props=SF),
 # New York (dpafinder NY page, checked against SONYMA official pages)
 P("ny-sonyma-dpal","SONYMA Down Payment Assistance Loan (DPAL)","State of New York Mortgage Agency (SONYMA)","NY","statewide","forgivable loan","Greater of $3,000 or 3% of the purchase price, up to $15,000",NY,max_num=15000,max_pct=3,props=SFCT,stacking="0% interest, no monthly payments, forgiven after 10 years; part may be repaid if you sell or refinance within the first 10 years. May only be used with a SONYMA mortgage. SONYMA will not allow the DPAL to be subordinate to another mortgage."),
 P("ny-sonyma-dpal-plus-2026","SONYMA DPAL PLUS 2026","State of New York Mortgage Agency (SONYMA)","NY","statewide","deferred loan","Up to $30,000",NY,max_num=30000,inc_text="Maximum household income is 60% of Area Median Income",props=SF,stacking="Limited enhanced down payment assistance loan, first come first served until funds are depleted. When used with other subsidies or grants, DPAL PLUS 2026 must be applied after the others. Originated by SONYMA participating lenders."),
 P("ny-nyc-homefirst","HomeFirst Down Payment Assistance Program","New York City Department of Housing Preservation and Development (HPD)","NY","New York City","forgivable loan","Up to $100,000",NY,max_num=100000,ftb=True,props=SFC),
 P("ny-yonkers-own-in-yonkers","Own in Yonkers","City of Yonkers","NY","Yonkers","forgivable loan","Up to 19% of the purchase price",NY,max_pct=19,stacking="Forgiven after 5 years."),
 # National
 P("us-chenoa-fund","Chenoa Fund","CBC Mortgage Agency","US","nationwide (all states except New York)","forgivable loan","3.5% or 5% of the purchase price or appraised value, whichever is less",FTHB,max_pct=5,ftb=False,credit=600,props=["single-family","townhome","condo","manufactured"],loans=["FHA"],stacking="Second mortgage paired with an FHA first mortgage only. Forgivable option is 0% interest with no monthly payment and is forgiven after 36 on time payments at 3.5% assistance or 120 on time payments at 5% assistance; a repayable 10 year option also exists. No income limit and no first time buyer requirement on the program. Not available in New York."),
 # Statewide programs from dpafinder state index names plus the published
 # 50 state HFA guide table (simplifiedloancalc, researched from HUD and
 # HFA publications). Amounts below are that guide's published caps.
 P("al-ahfa-step-up","Step Up Down Payment Assistance","Alabama Housing Finance Authority (AHFA)","AL","statewide","amortizing second","Up to $10,000",SLC,max_num=10000,props=SF),
 P("ak-ahfc-closing-cost","Closing Cost Assistance","Alaska Housing Finance Corporation (AHFC)","AK","statewide","deferred loan","Up to $10,000",SLC,max_num=10000,props=SF),
 P("ar-adfa-move-up-dpa","ADFA Move-Up Down Payment Assistance","Arkansas Development Finance Authority (ADFA)","AR","statewide","forgivable loan","Up to $10,000",SLC,max_num=10000,props=SF),
 P("az-home-plus","HOME Plus Down Payment Assistance","Arizona Industrial Development Authority","AZ","statewide","grant","Up to 5% of the loan amount (state guide lists Arizona assistance up to 5% / $20,000)",SLC,max_pct=5,ftb=False,props=SF),
 P("ct-chfa-dap","Down Payment Assistance Program (DAP) Loan","Connecticut Housing Finance Authority (CHFA)","CT","statewide","amortizing second",None,SLC,props=SF,stacking="Connecticut guide listing covers the DAP Loan and Time To Own together at up to $20,000; see program page for the DAP amount."),
 P("ct-chfa-time-to-own","Time To Own","Connecticut Housing Finance Authority (CHFA)","CT","statewide","forgivable loan",None,SLC,props=SF,stacking="Connecticut guide listing covers the DAP Loan and Time To Own together at up to $20,000; see program page for the Time To Own amount."),
 P("de-dsha-preferred-plus","Preferred Plus Down Payment Assistance","Delaware State Housing Authority (DSHA)","DE","statewide","forgivable loan","2% to 5% of the loan amount",SLC,max_pct=5,props=SF),
 P("ga-georgia-dream-standard","Georgia Dream Standard Down Payment Assistance","Georgia Department of Community Affairs (Georgia Dream)","GA","statewide","deferred loan","Up to $10,000, capped at 5% of the purchase price",SLC,max_num=10000,max_pct=5,ftb=True,props=SF,stacking="Deferred non forgivable second mortgage paired with a Georgia Dream first mortgage."),
 P("hi-hhfdc-hale-kamaaina","Hale Kamaaina Mortgage Program Down Payment Assistance","Hawaii Housing Finance and Development Corporation (HHFDC)","HI","statewide","deferred loan",None,"https://dpafinder.org/",props=SF),
 P("id-ihfa-dpa","Down Payment and Closing Cost Assistance","Idaho Housing and Finance Association","ID","statewide","amortizing second","Up to 3.5% of the loan amount",SLC,max_pct=3.5,props=SF),
 P("il-ihda-access-forgivable","IHDA Access Forgivable","Illinois Housing Development Authority (IHDA)","IL","statewide","forgivable loan","Up to $6,000",SLC,max_num=6000,ftb=True,props=SF,stacking="Forgiven over 10 years when conditions are met. Paired with an IHDA first mortgage."),
 P("il-ihda-access-deferred","IHDA Access Deferred","Illinois Housing Development Authority (IHDA)","IL","statewide","deferred loan",None,"https://dpafinder.org/",ftb=True,props=SF,stacking="Paired with an IHDA first mortgage."),
 P("il-ihda-access-repayable","IHDA Access Repayable","Illinois Housing Development Authority (IHDA)","IL","statewide","amortizing second",None,"https://dpafinder.org/",ftb=True,props=SF,stacking="Paired with an IHDA first mortgage."),
 P("in-ihcda-next-home","Next Home","Indiana Housing and Community Development Authority (IHCDA)","IN","statewide","forgivable loan","Up to 3.5% of the loan amount",SLC,max_pct=3.5,props=SF),
 P("ia-ifa-military","Military Homeownership Assistance Program","Iowa Finance Authority (IFA)","IA","statewide","grant","$5,000", "https://dpafinder.org/",max_num=5000,props=SF,stacking="For service members and veterans. IFA states it can be combined with FirstHome and Homes for Iowans.",compat=["ia-ifa-firsthome-plus"]),
 P("ia-ifa-firsthome-plus","FirstHome Plus Down Payment Assistance","Iowa Finance Authority (IFA)","IA","statewide","grant","Up to $2,500",SLC,max_num=2500,ftb=True,props=SF),
 P("ks-khrc-first-time","First Time Homebuyer Program","Kansas Housing Resources Corporation (KHRC)","KS","statewide","forgivable loan","Up to 4% of the loan amount",SLC,max_pct=4,ftb=True,props=SF),
 P("ky-khc-dpa","KHC Down Payment Assistance","Kentucky Housing Corporation (KHC)","KY","statewide","forgivable loan","Up to $10,000",SLC,max_num=10000,props=SF),
 P("la-lhc-market-rate-gnma","Market Rate GNMA Down Payment Assistance","Louisiana Housing Corporation (LHC)","LA","statewide","forgivable loan","Up to 4% of the loan amount",SLC,max_pct=4,props=SF,loans=["FHA","VA","USDA"]),
 P("me-mainehousing-advantage","First Home Loan Advantage","MaineHousing","ME","statewide","grant","Up to $5,000",SLC,max_num=5000,ftb=True,props=SF),
 P("md-mmp-1st-time-advantage","Maryland Mortgage Program 1st Time Advantage","Maryland Department of Housing and Community Development (DHCD)","MD","statewide","deferred loan",None,SLC,ftb=True,props=SF),
 P("ma-masshousing-dpa","MassHousing Down Payment Assistance","MassHousing","MA","statewide","deferred loan","Up to $30,000",SLC,max_num=30000,props=SF,stacking="Deferred second loan at 0% interest per the state guide."),
 P("mi-mshda-mi-10k","MI 10K DPA Loan","Michigan State Housing Development Authority (MSHDA)","MI","statewide","amortizing second","Up to $10,000", "https://dpafinder.org/",max_num=10000,props=SF),
 P("mn-mnhousing-deferred-payment","Deferred Payment Loan","Minnesota Housing","MN","statewide","deferred loan","Up to $18,000 (state guide cap across Minnesota Housing DPA loans)",SLC,max_num=18000,props=SF,stacking="Paired with a Minnesota Housing Start Up or Step Up first mortgage."),
 P("mn-mnhousing-monthly-payment","Monthly Payment Loan","Minnesota Housing","MN","statewide","amortizing second",None,"https://dpafinder.org/",props=SF,stacking="Paired with a Minnesota Housing Start Up or Step Up first mortgage."),
 P("ms-mhc-smart-solution","Smart Solution Down Payment Assistance","Mississippi Home Corporation (MHC)","MS","statewide","grant","Up to 3% of the loan amount",SLC,max_pct=3,props=SF),
 P("mo-mhdc-cash-assistance","Cash Assistance Loan","Missouri Housing Development Commission (MHDC)","MO","statewide","forgivable loan","Up to 4% of the loan amount",SLC,max_pct=4,props=SF),
 P("mt-montana-bond-advantage","Bond Advantage Down Payment Assistance","Montana Housing (Board of Housing)","MT","statewide","amortizing second","Up to 5% of the loan amount",SLC,max_pct=5,props=SF),
 P("nc-nchfa-1st-home-advantage","NC 1st Home Advantage Down Payment","North Carolina Housing Finance Agency (NCHFA)","NC","statewide","forgivable loan","$15,000",FTHB,max_num=15000,ftb=True,props=SF,stacking="For eligible first time buyers and military veterans, through NCHFA participating lenders."),
 P("nc-nchfa-home-advantage-dpa","NC Home Advantage Mortgage Down Payment Assistance","North Carolina Housing Finance Agency (NCHFA)","NC","statewide","forgivable loan","Up to 3% of the loan amount",SLC,max_pct=3,ftb=False,props=SF,stacking="For first time and move up buyers, through NCHFA participating lenders."),
 P("nd-ndhfa-dca","Down Payment and Closing Cost Assistance (DCA)","North Dakota Housing Finance Agency (NDHFA)","ND","statewide","deferred loan","Up to $16,000 (state guide cap across NDHFA DCA and Start assistance)",SLC,max_num=16000,props=SF),
 P("ne-nifa-homebuyer-assistance","Homebuyer Assistance","Nebraska Investment Finance Authority (NIFA)","NE","statewide","grant","Up to 5% of the loan amount",SLC,max_pct=5,props=SF),
 P("nh-nhhousing-home-flex-plus","Home Flex Plus Down Payment Assistance","New Hampshire Housing","NH","statewide","amortizing second","Up to $10,000",SLC,max_num=10000,props=SF),
 P("nh-nhhousing-cash-dpa","NH Housing Cash Downpayment Assistance","New Hampshire Housing","NH","statewide","deferred loan",None,"https://dpafinder.org/",props=SF),
 P("nj-njhmfa-dpa","NJHMFA First-Time Homebuyer Down Payment Assistance","New Jersey Housing and Mortgage Finance Agency (NJHMFA)","NJ","statewide","forgivable loan","Up to $15,000",SLC,max_num=15000,ftb=True,props=SF),
 P("nm-mfa-firstdown","FirstDown","New Mexico Mortgage Finance Authority (MFA)","NM","statewide","amortizing second","Up to $8,000",SLC,max_num=8000,ftb=True,props=SF),
 P("nm-mfa-homenow","HomeNow","New Mexico Mortgage Finance Authority (MFA)","NM","statewide","deferred loan",None,"https://dpafinder.org/",props=SF),
 P("oh-ohfa-your-choice","Your Choice! Down Payment Assistance","Ohio Housing Finance Agency (OHFA)","OH","statewide","forgivable loan","2.5% or 5% of the purchase price",SLC,max_pct=5,credit=640,props=SF,stacking="Buyer chooses 2.5% or 5% of the purchase price as down payment assistance with an OHFA first mortgage."),
 P("ok-ohfa-dpa","OHFA Homebuyer Down Payment and Closing Cost Assistance","Oklahoma Housing Finance Agency (OHFA)","OK","statewide","amortizing second","3.5% of the total loan amount",SLC,max_pct=3.5,props=SF,stacking="Paired with an OHFA first mortgage (GOLD or DREAM program)."),
 P("or-ohcs-dpa","OHCS Down Payment Assistance","Oregon Housing and Community Services (OHCS)","OR","statewide","deferred loan","Up to $15,000 (state guide cap for Oregon Bond assistance)",SLC,max_num=15000,credit=640,props=SF),
 P("pa-phfa-kfit","K-FIT Forgivable Loan","Pennsylvania Housing Finance Agency (PHFA)","PA","statewide","forgivable loan",None,SLC,credit=620,props=SF,stacking="Paired with a PHFA Keystone first mortgage."),
 P("pa-phfa-homestead","HOMEstead Down Payment and Closing Cost Assistance","Pennsylvania Housing Finance Agency (PHFA)","PA","statewide","forgivable loan",None,SLC,credit=620,props=SF),
 P("ri-rihousing-15kdpa","15kDPA","RIHousing","RI","statewide","deferred loan","$15,000", "https://dpafinder.org/",max_num=15000,ftb=True,props=SF),
 P("ri-rihousing-extra-assistance","Extra Assistance Down Payment Assistance","RIHousing","RI","statewide","grant","Up to $17,500",SLC,max_num=17500,credit=620,props=SF),
 P("sc-schousing-palmetto","Palmetto Home Advantage DPA","South Carolina State Housing Finance and Development Authority (SC Housing)","SC","statewide","forgivable loan","Up to 4% of the loan amount",SLC,max_pct=4,credit=640,props=SF),
 P("sd-sdhda-give-me-five","Give Me Five","South Dakota Housing (SDHDA)","SD","statewide","forgivable loan","5% of the first mortgage amount", "https://dpafinder.org/",max_pct=5,inc_text="Buyers must meet SD Housing income limits",price_num=410000,ftb=True,props=SF,stacking="Second mortgage at 0% interest with no monthly payments, forgiven after five years of living in the home as a principal residence. Used with an SD Housing first mortgage, for a limited time through participating lenders."),
 P("sd-sdhda-fixed-rate-plus","Fixed Rate Plus","South Dakota Housing (SDHDA)","SD","statewide","deferred loan",None,"https://dpafinder.org/",props=SF),
 P("tn-thda-great-choice-plus","Great Choice Plus Down Payment Assistance","Tennessee Housing Development Agency (THDA)","TN","statewide","deferred loan","Up to $8,000 (state guide cap)",SLC,max_num=8000,credit=640,props=SF,stacking="Paired with a THDA Great Choice first mortgage."),
 P("ut-uhc-dpa","UHC Down Payment Assistance","Utah Housing Corporation (UHC)","UT","statewide","amortizing second","Up to 4% of the loan amount",SLC,max_pct=4,credit=660,props=SF),
 P("va-virginia-housing-dpa-grant","Down Payment Assistance Grant","Virginia Housing","VA","statewide","grant","Up to 2.5% of the loan amount (state guide cap across the DPA Grant and Plus Second Mortgage)",SLC,max_pct=2.5,ftb=True,credit=620,props=SF),
 P("va-virginia-housing-plus-second","Plus Second Mortgage","Virginia Housing","VA","statewide","amortizing second",None,SLC,credit=620,props=SF),
 P("vt-vhfa-assist","VHFA ASSIST","Vermont Housing Finance Agency (VHFA)","VT","statewide","deferred loan","Up to $15,000",SLC,max_num=15000,credit=640,props=SF),
 P("wa-wshfc-home-advantage-dpa","Home Advantage Down Payment Assistance","Washington State Housing Finance Commission (WSHFC)","WA","statewide","deferred loan","Up to 5% of the loan amount",SLC,max_pct=5,ftb=False,credit=620,props=SF,stacking="0% interest second loan due on sale or refinance, paired with a WSHFC Home Advantage first mortgage."),
 P("wi-wheda-capital-access","Capital Access Down Payment Assistance","Wisconsin Housing and Economic Development Authority (WHEDA)","WI","statewide","deferred loan",None,"https://dpafinder.org/",props=SF,stacking="0.00% APR, no monthly payments for the life of the loan; pays in full when the first mortgage pays off. Property must be in a high housing need area.",status="paused (WHEDA Lender Update 2026-9: all Capital Access DPA funds reserved, program paused until more funds become available)"),
 P("wv-wvhdf-homeownership-dpa","Homeownership Program Down Payment Assistance","West Virginia Housing Development Fund (WVHDF)","WV","statewide","deferred loan","Up to $10,000",SLC,max_num=10000,props=SF),
 P("wy-wcda-homestretch","Home$tretch Down Payment Assistance","Wyoming Community Development Authority (WCDA)","WY","statewide","deferred loan","Up to $15,000","https://dpafinder.org/",max_num=15000,props=SF),
]

with open(os.path.join(HERE, "programs.json"), "w") as f:
    json.dump(programs, f, indent=1)
states = sorted({p["state"] for p in programs})
print("programs", len(programs), "states", len(states), states)
