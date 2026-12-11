"""Render benchmark medians as a three-panel concurrency chart."""

import csv
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt


ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "eval" / "results" / "llm_bench.csv"
OUTPUT = ROOT / "eval" / "results" / "llm_bench.png"


def main() -> None:
    with INPUT.open(newline="", encoding="utf-8") as stream:
        rows = list(csv.DictReader(stream))
    if not rows:
        raise SystemExit(f"No benchmark rows found in {INPUT}")

    metrics = [
        ("median_avg_ttft_s", "Median time to first token", "Seconds"),
        ("median_avg_total_s", "Median mean completion time", "Seconds"),
        ("median_chars_per_s", "Median aggregate output throughput", "Characters / second"),
    ]
    providers = sorted({row["provider"] for row in rows})
    colors = plt.get_cmap("tab10")
    fig, axes = plt.subplots(1, len(metrics), figsize=(13, 4.4), constrained_layout=True)
    fig.suptitle("StudyRAG LLM gateway benchmark", fontsize=15, fontweight="bold")

    for ax, (column, title, ylabel) in zip(axes, metrics, strict=True):
        for index, provider in enumerate(providers):
            series = sorted(
                (int(row["concurrency"]), float(row[column]))
                for row in rows
                if row["provider"] == provider and row.get(column, "")
            )
            if series:
                x_values, y_values = zip(*series, strict=True)
                ax.plot(
                    x_values,
                    y_values,
                    marker="o",
                    linewidth=2,
                    label=provider,
                    color=colors(index),
                )
        ax.set_title(title, fontsize=10)
        ax.set_xlabel("Concurrent requests")
        ax.set_ylabel(ylabel)
        ax.set_xticks(sorted({int(row["concurrency"]) for row in rows}))
        ax.grid(True, alpha=0.25)
        ax.spines[["top", "right"]].set_visible(False)

    axes[-1].legend(frameon=False)
    fig.savefig(OUTPUT, dpi=180, facecolor="white")
    print(f"Wrote {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
