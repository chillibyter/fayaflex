# FayaFlex first-time store downloads

On 27 December 2026 at 11:48 SAST the December report (slides 4 and 20) counted 91 `/download` pageviews by 81 estimated visitors. The pre-change refresh at 17:25 SAST counted 92 views by 82 visitors since 1 December (published website, all domains, pageviews only). Anonymous owner/test traffic cannot reliably be excluded. Both stores’ first-time totals were **unavailable** at both cutoffs. Views, tokens, signups and campaign clicks are not substitutes for downloads.

In **Owner → Weekly engagement funnel** (`/admin/funnel`), choose a store, expand Import and download its template. This is a normalized UTF-8 CSV, not a raw console export. Use App Store Connect First-Time Downloads by UTC day or Google Play Console first-time installers (new users only) by Pacific day. Do not time-shift daily aggregates. Filter to FayaFlex, remove identifiable test/owner data, exclude redownloads, and use consistent countries, sources and filters. Replace all example rows. For example (fictional Apple values):

```csv
date,scope,campaign,first_time_downloads
2026-12-01,total,,10
2026-12-01,campaign,Monday Friend,4
2026-12-01,unattributed,,withheld
2026-12-02,total,,missing
```

For Google use `first_time_installers` as the fourth heading. Use the store's exact case-sensitive campaign labels, one per day, quoting names containing commas. Include only non-overlapping campaign counts; never infer unattributed downloads by subtraction. A suppressed count is `withheld`; unreported counts are `missing`. Zero must be explicitly reported. If a value is provisional, leave it missing until finalized. Include one total row even if missing. Max 2,000 rows / 300 KB.

Preview before confirming. Each imported day replaces that store's **whole day**, including its breakdown. To correct it, submit all categories for that date, not just the changed number. Repeated identical days are skipped. The prior and current windows are consecutive 1, 7 or 28 day periods ending on the selected date, inclusive. Each row needs every day to show a sum, and both sums to show change. A campaign omitted throughout both windows has no row. Compare stores separately, never as unique people.
