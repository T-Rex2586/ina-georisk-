"""Preprocessing: imputasi dan encoding, fit hanya pada train."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, OrdinalEncoder, StandardScaler


@dataclass
class Preprocessor:
    transformer: ColumnTransformer
    numeric: tuple[str, ...]
    categorical: tuple[str, ...]

    @property
    def feature_names(self) -> list[str]:
        return [*self.numeric, *self.categorical]

    @property
    def categorical_indices(self) -> list[int]:
        if not self.categorical:
            return []
        return [len(self.numeric)]

    def transform(self, frame: pd.DataFrame) -> np.ndarray:
        return self.transformer.transform(frame)

    def transform_matrix(self, frame: pd.DataFrame) -> np.ndarray:
        """Transform + pastikan kolom kategorikal berupa integer non-negatif."""
        matrix = np.asarray(self.transformer.transform(frame))
        for index in self.categorical_indices:
            matrix[:, index] = np.clip(matrix[:, index], 0, None).astype(int)
        return matrix

    def save(self, path: Path) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(self, path)
        return path


def build_tree_preprocessor(numeric: tuple[str, ...], categorical: tuple[str, ...]) -> Preprocessor:
    """Untuk LightGBM: ordinal encoding, tanpa scaling."""
    transformers: list[tuple] = [("numeric", SimpleImputer(strategy="median"), list(numeric))]
    if categorical:
        transformers.append(
            (
                "categorical",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        (
                            "encoder",
                            OrdinalEncoder(
                                handle_unknown="use_encoded_value",
                                unknown_value=-1,
                                encoded_missing_value=-1,
                            ),
                        ),
                    ]
                ),
                list(categorical),
            )
        )
    transformer = ColumnTransformer(transformers=transformers, remainder="drop")
    return Preprocessor(transformer=transformer, numeric=numeric, categorical=categorical)


def build_linear_preprocessor(
    numeric: tuple[str, ...], categorical: tuple[str, ...]
) -> Preprocessor:
    """Untuk Logistic Regression: scaling + one-hot."""
    transformers: list[tuple] = [
        (
            "numeric",
            Pipeline(
                steps=[
                    ("imputer", SimpleImputer(strategy="median")),
                    ("scaler", StandardScaler()),
                ]
            ),
            list(numeric),
        )
    ]
    if categorical:
        transformers.append(
            (
                "categorical",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        ("encoder", OneHotEncoder(handle_unknown="ignore")),
                    ]
                ),
                list(categorical),
            )
        )
    transformer = ColumnTransformer(transformers=transformers, remainder="drop")
    return Preprocessor(transformer=transformer, numeric=numeric, categorical=categorical)
