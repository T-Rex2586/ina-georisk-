"""Pengujian preprocessing: fit hanya train dan penanganan kategori baru."""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.training.preprocess import Preprocessor, build_tree_preprocessor


def test_tree_preprocessor_imputes_and_encodes() -> None:
    train = pd.DataFrame(
        {
            "temp_mean": [10.0, 20.0, np.nan],
            "province": ["Aceh", "Bali", "Aceh"],
        }
    )
    valid = pd.DataFrame({"temp_mean": [np.nan], "province": ["Bali"]})

    pre: Preprocessor = build_tree_preprocessor(("temp_mean",), ("province",))
    pre.transformer.fit(train)

    matrix = pre.transform(valid)

    assert matrix[0, 0] == 15.0  # median train
    assert matrix[0, 1] == 1  # kategori Bali


def test_tree_preprocessor_maps_unknown_to_zero() -> None:
    train = pd.DataFrame({"temp_mean": [10.0, 12.0], "province": ["Aceh", "Bali"]})
    valid = pd.DataFrame({"temp_mean": [11.0], "province": ["Papua"]})

    pre = build_tree_preprocessor(("temp_mean",), ("province",))
    pre.transformer.fit(train)
    matrix = pre.transform_matrix(valid)

    assert matrix[0, 1] == 0
    assert matrix[0, 1] >= 0


def test_tree_preprocessor_indices() -> None:
    pre = build_tree_preprocessor(("a", "b"), ("c",))

    assert pre.categorical_indices == [2]
    assert pre.feature_names == ["a", "b", "c"]
