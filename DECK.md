# CrowdPulse — deck (10 slides)

> Paste each `##` block as one slide. Numbers come from the seeded dashboard;
> swap in your own screenshots on slides 5 and 6.

## 1. CrowdPulse
Many voices, one issue.
An early-warning system for civic problems — voice-first, anonymous, honest about how sure it is.

## 2. The problem
A broken streetlight, a garbage pile, a dry tap: each is reported by one person, to a form nobody reads, and disappears.
Municipal dashboards show tickets. Nobody sees the pattern forming.

## 3. The insight
The signal is not the complaint. It is the *coincidence* — five strangers, three languages, the same street, the same week.
Today that coincidence is invisible because every report becomes its own ticket.

## 4. How it works
Speak → normalize (English/Hindi/Telugu) → cluster into one live issue → score confidence → dashboard.
One report = one data point. Five reports = an issue with a trend.

## 5. Dashboard
*screenshot* — map on the left, ranked issues on the right, emerging banner on top.
25 reports from 14 devices · High confidence (86) · 3.2× vs yesterday.

## 6. Emerging detection + honest confidence
`confidence = 0.45·reporters + 0.25·text agreement + 0.15·geo tightness + 0.15·recency`
Never "confirmed" — "Medium confidence (58)", with the breakdown one click away. A human verifies; the system only suggests.

## 7. Voice-first for Bharat
No form. Dictate in English, Hindi or Telugu, review the transcript, send.
No account, hashed device, ~100 m location blur, transcript stored and audio discarded.
Works with Wispr Flow or with the browser's own mic — Flow is the good path, not a dependency.

## 8. Architecture
React + Leaflet → Express → analyze (one LLM call, rules fallback) → leader clustering → JSON store.
No external database, no map API key, no billing: it runs on a laptop with the wifi off.

## 9. Responsible by design
Anonymity by default · rate-limited · coordinates blurred · audio never stored.
Spam resistance from unique-device counting, not from asking people to trust us.
Honest uncertainty: a lone report scores Low (39) and says so.

## 10. Impact + roadmap
Today: a ward officer sees which issues are forming, not which tickets are oldest.
Next: WhatsApp voice notes and a missed-call line, so a feature phone is enough.
GitHub: <link> · Demo: <youtube link> · Built with Wispr Flow
