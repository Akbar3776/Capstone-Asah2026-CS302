import json
from collections.abc import Sequence
from pathlib import Path
from typing import Protocol, cast

import joblib
import numpy as np
from app.explain import PriorityExplainer
from app.schemas import (
    FEATURE_ORDER,
    PRIORITY_LABELS,
    CustomerFeatures,
    PredictionItem,
    PriorityLabel,
)
from numpy.typing import NDArray


class _ProbaModel(Protocol):
    classes_: NDArray[np.int64] | list[int] | list[str]

    def predict_proba(self, x: NDArray[np.float64]) -> NDArray[np.float64]: ...


class PriorityPredictor:
    def __init__(
        self,
        model: _ProbaModel,
        model_version: str,
        feature_order: tuple[str, ...],
        classes: tuple[PriorityLabel, ...],
    ) -> None:
        self._model = model
        self.model_version = model_version
        self.feature_order = feature_order
        self.classes = classes
        self._class_labels = self._resolve_class_labels()
        self._explainer: PriorityExplainer | None = None

    def _get_explainer(self) -> PriorityExplainer:
        if self._explainer is None:
            self._explainer = PriorityExplainer(
                model=self._model,
                feature_order=self.feature_order,
                class_labels=self._class_labels,
            )
        return self._explainer

    def _resolve_class_labels(self) -> list[PriorityLabel]:
        label_map: dict[str, PriorityLabel] = {lbl: lbl for lbl in PRIORITY_LABELS}
        resolved: list[PriorityLabel] = []
        for raw_cls in self._model.classes_:
            if isinstance(raw_cls, (int, np.integer)):
                resolved.append(self.classes[int(raw_cls)])
            else:
                label_str = str(raw_cls)
                if label_str not in label_map:
                    raise ValueError(f"Unknown model class label: {label_str}")
                resolved.append(label_map[label_str])
        return resolved

    def predict(
        self, customers: Sequence[CustomerFeatures], *, explain: bool = False
    ) -> list[PredictionItem]:
        matrix = np.asarray(
            [[float(getattr(c.features, name)) for name in self.feature_order] for c in customers],
            dtype=np.float64,
        )
        proba_matrix = self._model.predict_proba(matrix)
        class_labels = self._class_labels

        labels: list[PriorityLabel] = []
        probs_list: list[dict[PriorityLabel, float]] = []
        for row in proba_matrix:
            probs: dict[PriorityLabel, float] = dict.fromkeys(PRIORITY_LABELS, 0.0)
            for cls_label, val in zip(class_labels, row, strict=True):
                probs[cls_label] = float(val)

            total = sum(probs.values())
            if total > 0.0:
                probs = {lbl: val / total for lbl, val in probs.items()}

            best_label = max(PRIORITY_LABELS, key=lambda lbl: probs[lbl])
            labels.append(best_label)
            probs_list.append(probs)

        explanations = self._get_explainer().explain_batch(matrix, labels) if explain else None

        items: list[PredictionItem] = []
        for idx, customer in enumerate(customers):
            items.append(
                PredictionItem(
                    customer_id=customer.customer_id,
                    label=labels[idx],
                    probabilities=probs_list[idx],
                    top_factors=explanations[idx] if explanations is not None else None,
                )
            )
        return items


def load_predictor(model_path: Path) -> PriorityPredictor | None:
    if not model_path.exists():
        return None

    meta_path = model_path.with_name("metadata.json")
    if not meta_path.exists():
        raise FileNotFoundError(f"Metadata file not found alongside model: {meta_path}")

    metadata = json.loads(meta_path.read_text(encoding="utf-8"))
    feature_order = tuple(str(name) for name in metadata["feature_order"])
    if feature_order != FEATURE_ORDER:
        raise ValueError(f"Metadata feature_order mismatch: {feature_order} != {FEATURE_ORDER}")

    raw_classes = [str(c) for c in metadata["classes"]]
    if raw_classes != list(PRIORITY_LABELS):
        raise ValueError(f"Metadata classes mismatch: {raw_classes} != {list(PRIORITY_LABELS)}")

    model = cast(_ProbaModel, joblib.load(model_path))
    model_version = str(metadata["model_version"])
    return PriorityPredictor(
        model=model,
        model_version=model_version,
        feature_order=feature_order,
        classes=PRIORITY_LABELS,
    )
