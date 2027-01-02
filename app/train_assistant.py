"""Train and evaluate the local StudyFlow intent classifier using curated examples."""
import argparse
import collections
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "training" / "assistant_examples.json"
MODEL = ROOT / "models" / "assistant_intents.json"


def features(text):
    words = re.findall(r"[a-z0-9]+", text.lower())[:100]
    return words + [a + "_" + b for a, b in zip(words, words[1:])]


def train(examples):
    counts, documents = {}, {}
    vocab = set()
    for label, split in examples.items():
        counter = collections.Counter()
        for phrase in split["train"]:
            tokens = features(phrase)
            counter.update(tokens)
            vocab.update(tokens)
        counts[label] = dict(sorted(counter.items()))
        documents[label] = len(split["train"])
    return {"format": 1, "alpha": 0.5, "vocabulary": sorted(vocab),
            "counts": counts, "documents": documents}


def predict(model, text):
    tokens = features(text)
    vocab = set(model["vocabulary"])
    known = [t for t in tokens if t in vocab]
    if len(known) < 3:
        return "outside", 0.0
    alpha = model["alpha"]
    scores = {}
    total_docs = sum(model["documents"].values())
    for label, counts in model["counts"].items():
        denom = sum(counts.values()) + alpha * len(vocab)
        scores[label] = math.log(model["documents"][label] / total_docs) + sum(
            math.log((counts.get(t, 0) + alpha) / denom) for t in known)
    top = max(scores, key=scores.get)
    peak = scores[top]
    confidence = 1 / sum(math.exp(s - peak) for s in scores.values())
    if confidence < 0.55:
        return "outside", round(confidence, 4)
    return top, round(confidence, 4)


def evaluate(model, examples):
    confusion = collections.defaultdict(collections.Counter)
    for label, split in examples.items():
        for phrase in split["test"]:
            predicted, _ = predict(model, phrase)
            confusion[label][predicted] += 1
    total = sum(sum(row.values()) for row in confusion.values())
    correct = sum(row[label] for label, row in confusion.items())
    return {"correct": correct, "total": total, "accuracy": round(correct / total, 4),
            "confusion": {k: dict(v) for k, v in confusion.items()}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--evaluate-only", action="store_true")
    args = parser.parse_args()
    examples = json.loads(DATA.read_text())
    model = json.loads(MODEL.read_text()) if args.evaluate_only else train(examples)
    if not args.evaluate_only:
        MODEL.parent.mkdir(parents=True, exist_ok=True)
        MODEL.write_text(json.dumps(model, indent=2, sort_keys=True) + "\n")
    print(json.dumps(evaluate(model, examples), indent=2))
