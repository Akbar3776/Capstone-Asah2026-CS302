from collections.abc import Sequence
from typing import Any

import numpy as np
import shap
from app.schemas import FactorDirection, PriorityLabel, TopFactor
from numpy.typing import NDArray

INT_FEATURES: frozenset[str] = frozenset(
    {
        "days_since_last_visit",
        "visits_30d",
        "visits_90d",
        "reminders_sent_90d",
        "consecutive_no_response",
        "tenure_days",
    }
)


def format_factor_text(feature: str, value: int | float) -> str:
    if feature == "days_since_last_visit":
        return f"Sudah {int(value)} hari tidak datang"
    if feature == "visits_30d":
        return f"{int(value)} kunjungan dalam 30 hari terakhir"
    if feature == "visits_90d":
        return f"{int(value)} kunjungan dalam 90 hari terakhir"
    if feature == "no_show_rate_90d":
        return f"Tingkat tidak hadir 90 hari sebesar {round(float(value) * 100)}%"
    if feature == "cancel_rate_90d":
        return f"Tingkat pembatalan 90 hari sebesar {round(float(value) * 100)}%"
    if feature == "reminders_sent_90d":
        return f"{int(value)} reminder dikirim dalam 90 hari terakhir"
    if feature == "response_rate_90d":
        return f"Tingkat respons reminder 90 hari sebesar {round(float(value) * 100)}%"
    if feature == "consecutive_no_response":
        return f"{int(value)} reminder berturut-turut tidak direspons"
    if feature == "tenure_days":
        return f"Sudah bergabung selama {int(value)} hari"
    return f"{feature}: {value}"


def _unwrap_pipeline(model: object) -> tuple[list[Any], Any]:
    steps = getattr(model, "steps", None)
    if isinstance(steps, list) and len(steps) > 0:
        pre_steps = [step for _, step in steps[:-1]]
        final_estimator = steps[-1][1]
        return pre_steps, final_estimator
    return [], model


def _is_tree_estimator(estimator: object) -> bool:
    return (
        hasattr(estimator, "estimators_")
        or hasattr(estimator, "tree_")
        or hasattr(estimator, "get_booster")
    )


class PriorityExplainer:
    def __init__(
        self,
        model: object,
        feature_order: tuple[str, ...],
        class_labels: Sequence[PriorityLabel],
    ) -> None:
        self._feature_order = feature_order
        self._class_labels = list(class_labels)
        self._pre_steps, self._estimator = _unwrap_pipeline(model)
        self._tree_explainer: Any | None = (
            shap.TreeExplainer(self._estimator) if _is_tree_estimator(self._estimator) else None
        )

    def _transform_inputs(self, matrix: NDArray[np.float64]) -> NDArray[np.float64]:
        transformed = matrix
        for step in self._pre_steps:
            transformed = np.asarray(step.transform(transformed), dtype=np.float64)
        return transformed

    def _compute_all_contributions(self, x_transformed: NDArray[np.float64]) -> NDArray[np.float64]:
        n_rows, n_features = x_transformed.shape
        n_classes = len(self._class_labels)

        if self._tree_explainer is not None:
            raw_sv = self._tree_explainer.shap_values(x_transformed)
            if isinstance(raw_sv, list):
                stacked = np.stack([np.asarray(arr, dtype=np.float64) for arr in raw_sv], axis=-1)
                return stacked
            arr = np.asarray(raw_sv, dtype=np.float64)
            if arr.ndim == 3:
                return arr
            if arr.ndim == 2:
                out = np.zeros((n_rows, n_features, n_classes), dtype=np.float64)
                for idx in range(min(2, n_classes)):
                    out[:, :, idx] = arr if idx == 1 else -arr
                return out

        coef = getattr(self._estimator, "coef_", None)
        if coef is not None:
            coef_arr = np.asarray(coef, dtype=np.float64)
            if coef_arr.ndim == 1:
                coef_arr = np.vstack([-coef_arr, coef_arr])
            out = np.zeros((n_rows, n_features, n_classes), dtype=np.float64)
            for cls_idx in range(min(n_classes, coef_arr.shape[0])):
                out[:, :, cls_idx] = x_transformed * coef_arr[cls_idx]
            return out

        raise ValueError(f"Unsupported estimator for explanation: {type(self._estimator).__name__}")

    def explain_batch(
        self,
        matrix: NDArray[np.float64],
        predicted_labels: Sequence[PriorityLabel],
        top_k: int = 3,
    ) -> list[list[TopFactor]]:
        x_transformed = self._transform_inputs(matrix)
        contribs = self._compute_all_contributions(x_transformed)
        label_to_idx = {lbl: idx for idx, lbl in enumerate(self._class_labels)}
        k = max(2, min(top_k, len(self._feature_order)))

        all_factors: list[list[TopFactor]] = []
        for row_idx, pred_label in enumerate(predicted_labels):
            cls_idx = label_to_idx[pred_label]
            row_contribs = contribs[row_idx, :, cls_idx]
            ranked_indices = sorted(
                range(len(self._feature_order)),
                key=lambda i: abs(float(row_contribs[i])),
                reverse=True,
            )[:k]

            row_factors: list[TopFactor] = []
            for feat_idx in ranked_indices:
                feat_name = self._feature_order[feat_idx]
                raw_val = float(matrix[row_idx, feat_idx])
                typed_val: int | float = (
                    int(round(raw_val)) if feat_name in INT_FEATURES else round(raw_val, 4)
                )
                contrib_val = float(row_contribs[feat_idx])
                direction: FactorDirection = "up" if contrib_val >= 0.0 else "down"
                row_factors.append(
                    TopFactor(
                        feature=feat_name,
                        value=typed_val,
                        direction=direction,
                        text=format_factor_text(feat_name, typed_val),
                    )
                )
            all_factors.append(row_factors)

        return all_factors
