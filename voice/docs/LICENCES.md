# Initial licence register · 2026-12-21
- faster-whisper 1.2.1, MIT, https://github.com/SYSTRAN/faster-whisper/blob/master/LICENSE
- OpenAI Whisper models, MIT, https://github.com/openai/whisper#license ; CTranslate2 Ubuntu/Windows quantized artifacts used through faster-whisper may require retaining upstream notices; do not redistribute weights in the repo.
- AI4Bharat IndicConformer 600M, model card MIT, research candidate only, https://huggingface.co/ai4bharat/indic-conformer-600m-multilingual
- Local OS TTS only; OS synthesis is not redistributed. No external speech dataset included.
- AI4Bharat IndicConformer Telugu (`indicconformer_stt_te_hybrid_ctc_rnnt_large`), ONNX export by OpenVoiceOS, MIT, ungated: https://huggingface.co/OpenVoiceOS-Model-Exports/ai4bharat-indicconformer-te-onnx . Used for Telugu speech-to-text (int8, CPU). Weights stay in ignored voice/artifacts/asr; not committed.
- onnx-asr 0.13.0, MIT: https://github.com/istupakov/onnx-asr
