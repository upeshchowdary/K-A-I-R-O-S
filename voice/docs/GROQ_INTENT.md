# Optional Groq intent recognition

The default voice path stays local. In the isolated worktree, put one newly issued
key in the ignored root .env as KAIROS_VOICE_GROQ_API_KEY, then restart voice/start.py.
Never paste a key into chat or commit the file. No change to the legacy text-chat key.

On the editable transcript, users can opt in for that command only. The reviewed text
is sent to Groq only if local parsing did not recognize it. No audio, chat history,
app data or attachments are sent. Common commands and exact follow-ups make no call.
The fixed endpoint is used only on the loopback voice launcher. The network timeout
is 1.45 s; this budget does not include speech recognition or report retrieval.
HTTP errors, rate limits and invalid outputs fall back without retrying.

The model returns a schema-checked intent, never a tool call. Only known app pages
or one reported crop-price lookup are allowed. Unsupported or unclear requests do not
execute; if a price lookup is missing the district the UI asks for it. Market values
still come from the same local report adapter, and the follow-up read makes no second
Groq request. This is a local development preview, not production transcript consent.
See https://console.groq.com/docs/structured-outputs for model/schema details.
