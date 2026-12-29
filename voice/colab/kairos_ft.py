"""KAIROS Telugu speech fine-tune, run by voice/colab/telugu_asr_finetune.ipynb inside a
Python 3.10 environment (AI4Bharat's NeMo fork does not build on newer Pythons).

  python kairos_ft.py --stage data  --work DIR --lexicon lexicon.json [--smoke]
  python kairos_ft.py --stage train --work DIR [--smoke] [--steps N] [--lr X]

data:  farm commands from the lexicon spoken by Indic Parler-TTS in varied voices and
       rooms (one voice held out for testing) + real Telugu speech from FLEURS.
train: measure IndicConformer before, fine-tune, measure after, refuse a model that got
       worse, export the CTC head in the onnx-asr layout KAIROS loads, and check the ONNX.
"""
import argparse, json, os, random, re, shutil, urllib.request
from pathlib import Path
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")

ap = argparse.ArgumentParser()
ap.add_argument("--stage", choices=["data", "synth", "train"], required=True)
ap.add_argument("--shard", type=int, default=0)   # synth: which GPU's share of the jobs
ap.add_argument("--shards", type=int, default=1)
ap.add_argument("--work", required=True)
ap.add_argument("--lexicon")
ap.add_argument("--smoke", action="store_true")
ap.add_argument("--steps", type=int, default=2500)
ap.add_argument("--lr", type=float, default=3e-5)
ap.add_argument("--batch", type=int, default=8)  # x2 gradient accumulation = 16 per step; RNN-T memory grows with T x U
args = ap.parse_args()
WORK = Path(args.work); WORK.mkdir(parents=True, exist_ok=True)
random.seed(20261222)
N_TRAIN, N_TEST, F_TRAIN, F_TEST = (24, 12, 48, 24) if args.smoke else (900, 150, 1500, 300)
STEPS = 30 if args.smoke else args.steps

TE = lambda words: [w for w in words if any("\u0c00" <= c <= "\u0c7f" for c in w) and " " not in w]
PAGES = ["మార్కెట్", "మ్యాప్", "వాతావరణం", "వెదర్", "లెడ్జర్", "ఖర్చులు", "పనులు", "పొలాలు", "డబ్బు", "పథకాలు", "ఎరువులు", "హోమ్", "సెట్టింగ్స్"]


JOIN_ENDINGS = re.compile(r"\s+(లో|లోని|కి|కు|ని|ను|తో|దాకా|వరకు)(?=\s|$)")


def vocabulary():
    lex = json.loads(Path(args.lexicon or WORK / "lexicon.json").read_text(encoding="utf-8"))
    districts = [TE(v)[0] for v in lex["districts"].values() if TE(v)]
    crops = [TE(v)[0] for v in lex["crops"].values() if TE(v)] + ["వేరుశనగ", "కంది", "పసుపు", "అరటి", "కొబ్బరి", "చెరకు"]
    return districts, crops


def stage_data():
    import numpy as np, soundfile as sf, librosa, torch
    shutil.copy(args.lexicon, WORK / "lexicon.json")
    districts, crops = vocabulary()
    amounts = ["ఐదు వందల", "వెయ్యి", "పదిహేను వందల", "రెండు వేల", "మూడు వేల", "ఐదు వేల", "పది వేల"]
    qty = ["పది", "ఇరవై", "ముప్పై", "యాభై"]
    fields = ["తూర్పు పొలం", "పడమర పొలం", "కాలువ పక్క పొలం", "ఉత్తరం పొలం"]
    tasks = ["కలుపు తీయాలి", "నీళ్లు పెట్టాలి", "ఎరువు చల్లాలి", "కోత కోయాలి"]
    day = ["ఈరోజు", "నిన్న", "ఇవాళ", ""]
    templates = [
        "{d} {c} రేటు ఎంత", "{d} లో {c} ధర చెప్పు", "{day} {d} మార్కెట్ లో {c} ఎంత పలికింది", "{c} రేటు చూపించు",
        "{d} జిల్లా {c} ధరలు", "మరి {d} లో", "నిన్న ఎంత ఉంది", "{c} ధర ఎలా ఉంది", "{d} లో {c} రేట్లు చూపించండి",
        "{p} తెరువు", "{p} చూపించు", "{p} పేజీ ఓపెన్ చెయ్యి", "{p} కి వెళ్ళు", "ఇప్పుడు {p} పేజీ",
        "రేపు {d} లో వర్షం పడుతుందా", "{d} లో వాతావరణం ఎలా ఉంది", "మరి ఎల్లుండి సంగతి ఏంటి",
        "ఈ సీజన్ లో నా లాభం ఎంత వచ్చింది", "ఎక్కువ ఖర్చు దేనికి అయింది", "ఈరోజు కూలీలకు {a} రూపాయలు ఖర్చు అయింది రాసుకో",
        "{q} క్వింటాళ్ల {c} అమ్మాను", "ఎరువులకి {a} రూపాయలు ఖర్చు పెట్టా", "రేపు {f} లో {t} అని గుర్తు పెట్టు",
        "మ్యాప్ లో నా పొలం చూపించు", "ఎన్ డి వి ఐ లేయర్ పెట్టు", "శాటిలైట్ వ్యూ కి మార్చు", "నా ఫీల్డ్స్ లో ఏ ఫీల్డ్ కి నీటి కొరత ఉంది",
        "పీఎం కిసాన్ కి నేను అర్హుడినా", "యూరియా ఎక్కడ తక్కువ ధరకి దొరుకుతుంది", "వెనక్కి వెళ్ళు", "ఆపు", "మళ్ళీ చెప్పు",
        "కాదు {d} జిల్లా", "అది కాదు {c} రేటు", "{d} లో {c} రేటు ఎంత ఉందో చూపించు",
    ]

    def sentence():
        s = random.choice(templates).format(d=random.choice(districts), c=random.choice(crops), p=random.choice(PAGES),
            a=random.choice(amounts), q=random.choice(qty), f=random.choice(fields), t=random.choice(tasks), day=random.choice(day))
        # Written Telugu joins case endings to the word ("గుంటూరులో", "పేజీకి"), as FLEURS does. Version 1
        # spaced them, the model learned to split them, and FLEURS word errors rose 0.6 points.
        return JOIN_ENDINGS.sub(r"\1", " ".join(s.split()))

    # Telugu voices of Indic Parler-TTS; Kiran is never trained on, so the test is a new speaker.
    jobs = [{"text": sentence(), "voices": ["Prakash", "Lalitha"], "split": "synth_train", "idx": i} for i in range(N_TRAIN)]
    jobs += [{"text": sentence(), "voices": ["Kiran"], "split": "synth_test", "idx": i} for i in range(N_TEST)]
    (WORK / "jobs.json").write_text(json.dumps(jobs, ensure_ascii=False), encoding="utf-8")
    gpus = max(1, torch.cuda.device_count())
    if gpus > 1:
        # One speech-generation process per GPU (Kaggle gives two T4s): about twice as fast.
        import os, subprocess, sys
        procs = [subprocess.Popen([sys.executable, __file__, "--stage", "synth", "--work", str(WORK), "--shard", str(k), "--shards", str(gpus)]
                                  + (["--smoke"] if args.smoke else []), env={**os.environ, "CUDA_VISIBLE_DEVICES": str(k)}) for k in range(gpus)]
        if any(p.wait() != 0 for p in procs):  # fall back to one GPU rather than lose the run
            print("parallel speech generation failed; retrying on one GPU", flush=True)
            gpus = 1; args.shard, args.shards = 0, 1
            stage_synth()
    else:
        args.shard, args.shards = 0, 1
        stage_synth()
    made = [r for k in range(gpus) for r in json.loads((WORK / f"rows_{k}.json").read_text(encoding="utf-8"))]
    synth_train = sorted((r for r in made if r["split"] == "synth_train"), key=lambda r: r["idx"])
    synth_test = sorted((r for r in made if r["split"] == "synth_test"), key=lambda r: r["idx"])
    for r in made:
        r.pop("split"); r.pop("idx")

    from datasets import load_dataset

    def fleurs(split, limit):
        ds = load_dataset("google/fleurs", "te_in", split=split, trust_remote_code=True)
        rows, d = [], WORK / f"fleurs_{split}"; d.mkdir(exist_ok=True)
        for k, ex in enumerate(ds.select(range(min(limit, len(ds))))):
            a = ex["audio"]
            audio = librosa.resample(np.asarray(a["array"], dtype=np.float32), orig_sr=a["sampling_rate"], target_sr=16000)
            p = d / f"{k:05d}.wav"; sf.write(p, audio, 16000)
            rows.append({"audio_filepath": str(p), "duration": len(audio) / 16000, "text": ex["transcription"].strip(), "lang": "te"})
        return rows

    fleurs_train, fleurs_test = fleurs("train", F_TRAIN), fleurs("test", F_TEST)
    train_rows = synth_train + fleurs_train
    random.shuffle(train_rows)
    keep = lambda rows: [r for r in rows if 0.3 < r["duration"] < 20]
    for name, rows in (("train", keep(train_rows)), ("val", keep(synth_test[:60] + fleurs_test[:60])),
                       ("synth_test", synth_test), ("fleurs_test", fleurs_test)):
        (WORK / f"{name}.json").write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows), encoding="utf-8")
        print(name, len(rows), "clips")


def stage_synth():
    """This process's share of jobs.json, spoken by Indic Parler-TTS on its GPU."""
    import numpy as np, soundfile as sf, librosa, torch
    from parler_tts import ParlerTTSForConditionalGeneration
    from transformers import AutoTokenizer
    random.seed(20261222 + 1000 * args.shard); np.random.seed(20261222 + args.shard)
    jobs = json.loads((WORK / "jobs.json").read_text(encoding="utf-8"))[args.shard::args.shards]
    dev = "cuda"
    tts = ParlerTTSForConditionalGeneration.from_pretrained("ai4bharat/indic-parler-tts", torch_dtype=torch.float16).to(dev)
    tok = AutoTokenizer.from_pretrained("ai4bharat/indic-parler-tts")
    dtok = AutoTokenizer.from_pretrained(tts.config.text_encoder._name_or_path)
    sr_tts = tts.config.sampling_rate
    pace = ["slowly", "at a moderate pace", "quickly"]; pitch = ["low-pitched", "moderate-pitched", "high-pitched"]
    room = ["a close-sounding environment with clear audio", "a slightly noisy environment", "a distant-sounding, slightly echoey room"]
    out, batch = [], 8
    for i in range(0, len(jobs), batch):
        chunk = jobs[i:i + batch]
        descs = [f"{random.choice(j['voices'])} speaks {random.choice(pace)} with a {random.choice(pitch)}, expressive voice, recorded in {random.choice(room)}." for j in chunk]
        d = dtok(descs, return_tensors="pt", padding=True).to(dev)
        p = tok([j["text"] for j in chunk], return_tensors="pt", padding=True).to(dev)
        with torch.no_grad():
            gen = tts.generate(input_ids=d.input_ids, attention_mask=d.attention_mask, prompt_input_ids=p.input_ids,
                               prompt_attention_mask=p.attention_mask, do_sample=True, return_dict_in_generate=True)
        for k, job in enumerate(chunk):
            audio = gen.sequences[k, :gen.audios_length[k]].float().cpu().numpy()
            if len(audio) < 2000:  # a failed generation; skip before any filtering
                continue
            audio = librosa.resample(audio, orig_sr=sr_tts, target_sr=16000)
            if len(audio) < 4000:
                continue
            # The farmer's phone or laptop mic: gain, a little hiss, sometimes a thin band.
            audio = audio * random.uniform(0.3, 1.0) + np.random.randn(len(audio)) * random.uniform(0, 0.006)
            if random.random() < 0.3:
                audio = librosa.effects.preemphasis(audio, coef=0.5)
            folder = WORK / job["split"]; folder.mkdir(exist_ok=True)
            path = folder / f"{job['idx']:05d}.wav"; sf.write(path, np.clip(audio, -1, 1), 16000)
            out.append({"audio_filepath": str(path), "duration": len(audio) / 16000, "text": job["text"], "lang": "te",
                        "split": job["split"], "idx": job["idx"]})
        print(f"GPU {args.shard}: {min(i + batch, len(jobs))}/{len(jobs)}", flush=True)
    (WORK / f"rows_{args.shard}.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")


def rows(name):
    return [json.loads(l) for l in (WORK / f"{name}.json").read_text(encoding="utf-8").splitlines() if l.strip()]


def stage_train():
    import jiwer
    import nemo.collections.asr as nemo_asr
    from omegaconf import open_dict
    # NeMo 1.x models are pytorch_lightning modules; the newer `lightning` Trainer rejects them.
    import pytorch_lightning as pl
    districts, crops = vocabulary()
    keywords = set(districts + crops + PAGES)
    synth_test, fleurs_test = rows("synth_test"), rows("fleurs_test")

    # The .nemo is not named after the repo (indicconformer_stt_te_hybrid_rnnt_large.nemo), so
    # from_pretrained misses it: download the file itself and restore from it.
    from huggingface_hub import hf_hub_download, list_repo_files
    repo = "ai4bharat/indicconformer_stt_te_hybrid_ctc_rnnt_large"
    nemo_file = next(f for f in list_repo_files(repo) if f.endswith(".nemo"))
    asr = nemo_asr.models.ASRModel.restore_from(hf_hub_download(repo, nemo_file))
    asr.cur_decoder = "ctc"
    print("model:", type(asr).__name__, "| train_ds keys:", list(asr.cfg.train_ds.keys()), flush=True)

    def te_tokenizer():
        tok = asr.tokenizer
        return tok.tokenizers_dict["te"] if hasattr(tok, "tokenizers_dict") else tok

    def te_vocab_size():
        return te_tokenizer().vocab_size

    print("tokenizer:", type(asr.tokenizer).__name__, "| Telugu tokens:", te_vocab_size(), flush=True)

    def transcribe(rs):
        try:
            out = asr.transcribe([r["audio_filepath"] for r in rs], batch_size=16, logprobs=False, language_id="te")
        except TypeError:
            out = asr.transcribe([r["audio_filepath"] for r in rs], batch_size=16)
        out = out[0] if isinstance(out, tuple) else out
        return [o.text if hasattr(o, "text") else o for o in out]

    def score(rs, hyps):
        refs = [r["text"] for r in rs]
        hit = sum(k in h for r, h in zip(refs, hyps) for k in keywords if k in r)
        tot = sum(k in r for r in refs for k in keywords)
        return {"wer": round(100 * jiwer.wer(refs, hyps), 2), "cer": round(100 * jiwer.cer(refs, hyps), 2), "keywords": f"{hit}/{tot}"}

    def measure():
        return {"farm (held-out voice)": score(synth_test, transcribe(synth_test)), "FLEURS test": score(fleurs_test, transcribe(fleurs_test))}

    before = measure()
    print("BEFORE", json.dumps(before, ensure_ascii=False), flush=True)

    with open_dict(asr.cfg):
        for key, name, shuffle in (("train_ds", "train", True), ("validation_ds", "val", False)):
            c = asr.cfg[key]
            c.manifest_filepath = str(WORK / f"{name}.json"); c.batch_size = args.batch; c.shuffle = shuffle; c.num_workers = 2
            c.is_tarred = False; c.tarred_audio_filepaths = None; c.max_duration = 12; c.min_duration = 0.3
            # AI4Bharat trained with a concatenation of per-language manifests; ours is one Telugu manifest
            # (rows carry "lang": "te" for return_language_id).
            if "is_concat" in c:
                c.is_concat = False
        asr.cfg.optim.lr = args.lr
        asr.cfg.optim.sched = {"name": "CosineAnnealing", "warmup_steps": min(150, STEPS // 5), "min_lr": 1e-6}
    # The numba CUDA RNN-T loss fails to find its device inside training on Kaggle's driver; the
    # pure PyTorch RNN-T loss is exact and fits short commands. Only the CTC head is exported.
    from nemo.collections.asr.losses.rnnt import RNNTLoss
    # AI4Bharat's model shares one multilingual tokenizer (22 x 256 tokens) but its heads only
    # emit the chosen language's 256 tokens + blank ("multisoftmax"): size the loss to Telugu.
    asr.loss = RNNTLoss(num_classes=te_vocab_size(), loss_name="pytorch")
    # NeMo's "pytorch" RNN-T loss loops in Python (far too slow for 2,500 steps); torchaudio's is a
    # fused CUDA kernel with the same maths. NeMo calls it per utterance (reduction None).
    import torch, torchaudio.functional as taf
    offset = getattr(asr.tokenizer, "token_id_offset", {}).get("te", 0) if hasattr(asr.tokenizer, "tokenizers_dict") else 0

    class TorchaudioRNNT(torch.nn.Module):
        def __init__(self, blank):
            super().__init__(); self.blank = blank; self.reduction = None; self.seen = False

        def forward(self, acts, labels, act_lens, label_lens):
            labels = labels.long()
            if labels.max() >= self.blank and offset:  # aggregate ids -> this language's ids
                labels = (labels - offset).clamp(min=0)
            if not self.seen:
                print(f"rnnt: acts {tuple(acts.shape)} labels {int(labels.min())}..{int(labels.max())} blank {self.blank}", flush=True)
                self.seen = True
            return taf.rnnt_loss(acts.float(), labels.int(), act_lens.int(), label_lens.int(), blank=self.blank, reduction="none")

    asr.loss._loss = TorchaudioRNNT(te_vocab_size())
    if getattr(asr.joint, "fuse_loss_wer", False):
        asr.joint.set_loss(asr.loss)
    asr.setup_training_data(asr.cfg.train_ds)
    asr.setup_multiple_validation_data(asr.cfg.validation_ds)
    asr.setup_optimization(asr.cfg.optim)
    trainer = pl.Trainer(devices=1, accelerator="gpu", max_steps=STEPS, precision="16-mixed", val_check_interval=min(500, STEPS), check_val_every_n_epoch=None,
                         log_every_n_steps=25, enable_checkpointing=False, logger=False, gradient_clip_val=1.0,
                         accumulate_grad_batches=2)
    asr.set_trainer(trainer)
    trainer.fit(asr)
    asr.cur_decoder = "ctc"

    after = measure()
    print("AFTER ", json.dumps(after, ensure_ascii=False), flush=True)
    better = after["farm (held-out voice)"]["wer"] < before["farm (held-out voice)"]["wer"]
    kept = after["FLEURS test"]["wer"] <= before["FLEURS test"]["wer"] + 1.0
    ship = better and kept
    if args.smoke:
        print("SMOKE RUN: packaging anyway to test the export; do not deploy it"); ship = True
    if not ship:
        raise SystemExit("NOT SHIPPING: no gain on farm speech, or general Telugu got worse by more than 1 point.")

    import onnx_asr
    out = WORK / "indicconformer-te-kairos"; shutil.rmtree(out, ignore_errors=True); out.mkdir()
    # The CTC layer scores all 22 languages and picks Telugu with a mask at run time (multisoftmax).
    # The app's runtime has no language input, so keep only Telugu's rows: 256 tokens + blank, in
    # the same order as the deployed vocab.txt.
    dec = asr.ctc_decoder
    if getattr(dec, "multisoftmax", False) and getattr(dec, "language_masks", None) is not None:
        import torch
        mask = torch.as_tensor(dec.language_masks["te"], dtype=torch.bool)
        conv = dec.decoder_layers[0]
        mask = mask.to(conv.weight.device)
        te_conv = torch.nn.Conv1d(conv.in_channels, int(mask.sum()), kernel_size=1, bias=True).to(conv.weight.device, conv.weight.dtype)
        with torch.no_grad():
            te_conv.weight.copy_(conv.weight[mask]); te_conv.bias.copy_(conv.bias[mask])
        dec.decoder_layers[0] = te_conv
        dec.multisoftmax = False; dec._num_classes = int(mask.sum())
        print("CTC head cut to Telugu:", int(mask.sum()), "outputs", flush=True)
    asr.eval(); asr.set_export_config({"decoder_type": "ctc"})
    asr.export(str(out / "model.onnx"))
    ref = "https://huggingface.co/OpenVoiceOS-Model-Exports/ai4bharat-indicconformer-te-onnx/resolve/main/"
    for name in ("config.json", "vocab.txt"):
        urllib.request.urlretrieve(ref + name, out / name)
    ref_tokens = [l.rsplit(" ", 1)[0] for l in (out / "vocab.txt").read_text(encoding="utf-8").splitlines()]
    mine = [te_tokenizer().ids_to_tokens([i])[0] for i in range(te_vocab_size())] + ["<blk>"]
    if mine != ref_tokens:
        raise SystemExit(f"Tokenizer differs from the deployed export ({len(mine)} vs {len(ref_tokens)} tokens)")
    model = onnx_asr.load_model("nemo-conformer-ctc", str(out))
    onnx_score = score(synth_test, [model.recognize(r["audio_filepath"]) for r in synth_test])
    print("ONNX on held-out farm speech:", onnx_score, flush=True)
    # onnx-asr computes its own features and decodes greedily; a few points apart is normal, more is a broken export.
    if abs(onnx_score["wer"] - after["farm (held-out voice)"]["wer"]) >= 8:
        raise SystemExit("ONNX output does not match the trained model")
    (out / "TRAINING.json").write_text(json.dumps({"before": before, "after": after, "onnx": onnx_score, "steps": STEPS, "lr": args.lr,
        "smoke": args.smoke, "train_clips": len(rows("train")),
        "data": "FLEURS te_in (CC BY 4.0) + Indic Parler-TTS (Apache-2.0) synthetic farm commands"}, ensure_ascii=False, indent=2), encoding="utf-8")
    print("PACKAGED", out, flush=True)


{"data": stage_data, "synth": stage_synth, "train": stage_train}[args.stage]()
