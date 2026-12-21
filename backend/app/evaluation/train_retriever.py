"""Fine-tune the local SentenceTransformer embedding model (all-MiniLM-L6-v2) on academic Q&A pairs.

Usage (from backend/):
    .\\venv\\Scripts\\python.exe -m app.evaluation.train_retriever --epochs 5 --batch-size 8
"""

import argparse
import json
import os
from pathlib import Path

from dotenv import load_dotenv
from sentence_transformers import InputExample, SentenceTransformer
from sentence_transformers.sentence_transformer import losses
from torch.utils.data import DataLoader

load_dotenv(Path(__file__).resolve().parent.parent.parent.parent / ".env")
if os.getenv("HF_TOKEN"):
    os.environ["HUGGINGFACE_HUB_TOKEN"] = os.environ["HF_TOKEN"]

EVAL_DIR = Path(__file__).resolve().parent
DEFAULT_DATASET = EVAL_DIR / "dataset.json"
DEFAULT_OUTPUT = EVAL_DIR.parent.parent / "models" / "doculens-minilm-finetuned"


def load_training_examples(dataset_path: Path) -> list[InputExample]:
    """Build positive (question, relevant_passage) pairs from evaluation dataset."""
    data = json.loads(dataset_path.read_text(encoding="utf-8"))
    chunk_map: dict[str, str] = {}
    for doc in data.get("documents", []):
        for chunk in doc.get("chunks", []):
            chunk_map[chunk["id"]] = chunk["content"]

    examples: list[InputExample] = []
    for q in data.get("questions", []):
        q_text = q["question"]
        for cid in q.get("relevant_chunk_ids", []):
            if cid in chunk_map:
                examples.append(InputExample(texts=[q_text, chunk_map[cid]]))
        if q.get("expected_answer"):
            examples.append(InputExample(texts=[q_text, q["expected_answer"]]))
    return examples


def load_hf_examples(hf_dataset: str, max_samples: int) -> list[InputExample]:
    """Load large (query, positive_passage) pairs from Hugging Face Hub."""
    from datasets import load_dataset

    print(f"Downloading/loading Hugging Face dataset: {hf_dataset} (max_samples={max_samples})...")
    if hf_dataset == "allenai/qasper":
        ds = load_dataset("allenai/qasper", split="train", revision="main")  # nosec B615
        examples: list[InputExample] = []
        for row in ds:
            full_text = " ".join(
                p for sec in (row.get("full_text") or {}).get("paragraphs", []) for p in sec
            )[:1200]
            questions = (row.get("qas") or {}).get("question", [])
            for q in questions:
                if q and full_text:
                    examples.append(InputExample(texts=[q, full_text]))
                    if len(examples) >= max_samples:
                        return examples
        return examples

    ds = load_dataset(hf_dataset, split="train", revision="main")  # nosec B615
    examples = []
    for row in ds:
        q = row.get("query") or row.get("question") or row.get("anchor") or row.get("sentence1")
        pos = row.get("positive") or row.get("passage") or row.get("answer") or row.get("sentence2")
        if isinstance(pos, list) and pos:
            pos = pos[0]
        if q and pos:
            examples.append(InputExample(texts=[str(q), str(pos)]))
            if len(examples) >= max_samples:
                break
    return examples


def main() -> None:
    parser = argparse.ArgumentParser(description="Fine-tune DocuLens AI embedding model.")
    parser.add_argument("--base-model", default="all-MiniLM-L6-v2")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    parser.add_argument(
        "--hf-dataset",
        default="",
        help="Optional Hugging Face dataset (e.g. 'sentence-transformers/natural-questions' or 'allenai/qasper')",
    )
    parser.add_argument("--max-samples", type=int, default=30000)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--epochs", type=int, default=5)
    parser.add_argument("--batch-size", type=int, default=4)
    args = parser.parse_args()

    examples = (
        load_hf_examples(args.hf_dataset, args.max_samples)
        if args.hf_dataset
        else load_training_examples(args.dataset)
    )
    if not examples:
        raise RuntimeError(f"No training examples found in {args.dataset}")

    print(f"Loaded {len(examples)} training pairs. Loading {args.base_model}...")
    model = SentenceTransformer(args.base_model)
    train_dataloader = DataLoader(examples, shuffle=True, batch_size=args.batch_size)
    train_loss = losses.MultipleNegativesRankingLoss(model=model)

    args.output.mkdir(parents=True, exist_ok=True)
    warmup_steps = max(1, int(len(train_dataloader) * args.epochs * 0.1))

    print(f"Starting CPU/GPU training for {args.epochs} epochs -> {args.output}")
    model.fit(
        train_objectives=[(train_dataloader, train_loss)],
        epochs=args.epochs,
        warmup_steps=warmup_steps,
        output_path=str(args.output),
        checkpoint_path=str(args.output / "checkpoints"),
        checkpoint_save_steps=50,
        show_progress_bar=True,
    )
    print(f"Training complete! Saved fine-tuned model to: {args.output}")


if __name__ == "__main__":
    main()
