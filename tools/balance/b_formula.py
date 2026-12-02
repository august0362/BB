"""Analytical baseline B0, formula fitting, held-out evaluation, and sensitivity analysis (Phase 7.2).

No tank identity or tank name is ever used as a predictive feature.
Train/val/test splits are strictly grouped by tank configuration (`config_id`).
"""
from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Any, Mapping, Sequence

import numpy as np

ARMOR_CONSTANT_K = 300.0


@dataclass(frozen=True)
class ReferenceProfile:
    """Fixed reference environment constants for B0 baseline calculation."""

    ref_hp: float = 3800.0
    ref_attack: float = 260.0
    ref_fire_interval_ms: float = 850.0
    ref_phys_armor: float = 170.0
    ref_eng_armor: float = 170.0
    ref_phys_pen: float = 25.0
    ref_eng_pen: float = 20.0
    ref_move_speed: float = 165.0
    ref_fire_range: float = 480.0
    ref_proj_speed: float = 700.0
    incoming_phys_share: float = 0.50


def effective_armor_val(armor: float, pen_flat: float = 0.0, pen_pct: float = 0.0) -> float:
    if armor < 0.0:
        return armor
    return max(0.0, armor * (1.0 - max(0.0, min(1.0, pen_pct))) - max(0.0, pen_flat))


def armor_multiplier_val(eff_armor: float, k: float = ARMOR_CONSTANT_K) -> float:
    if eff_armor >= 0.0:
        return k / (k + eff_armor)
    return 2.0 - k / (k - eff_armor)


def estimate_hit_probability(
    fire_range: float,
    proj_speed: float,
    target_move_speed: float = 165.0,
    contact_radius: float = 36.0,
) -> float:
    """Smooth bounded hit-probability proxy from projectile travel time vs target lateral dodge."""
    if proj_speed <= 0.0:
        return 0.96
    # Representative combat engagement distance: capped so higher max range does not
    # artificially penalize hit probability at medium range, and smoothly blends melee (<340).
    engage_dist = min(312.0, max(72.0, 0.55 * fire_range))
    travel_s = engage_dist / max(1.0, proj_speed)
    lateral_drift = target_move_speed * travel_s * 0.45
    ratio = lateral_drift / max(1.0, contact_radius * 2.2)
    ranged_hit = 1.0 / (1.0 + ratio * ratio)
    # Smooth blend toward melee certainty around 340 units
    melee_blend = 1.0 / (1.0 + math.exp((fire_range - 340.0) / 25.0))
    return max(0.45, min(0.98, melee_blend * 0.96 + (1.0 - melee_blend) * ranged_hit))


def estimate_uptime(fire_range: float, move_speed: float, ref: ReferenceProfile) -> float:
    """Range & mobility interaction factor capturing approach/kiting uptime."""
    range_ratio = max(0.5, min(1.6, fire_range / ref.ref_fire_range))
    speed_ratio = max(0.6, min(1.5, move_speed / ref.ref_move_speed))
    # Longer range improves early uptime; higher speed improves pursuit/kiting uptime.
    uptime = 0.72 + 0.16 * math.log(range_ratio) + 0.22 * math.log(speed_ratio)
    return max(0.45, min(1.15, uptime))


def analytical_effective_dps(cfg: Mapping[str, Any], ref: ReferenceProfile = ReferenceProfile()) -> float:
    school = str(cfg.get("basic_school", "physical"))
    if school == "energy":
        atk = float(cfg.get("energy_attack", 0.0))
        pen = float(cfg.get("energy_pen", 0.0))
        target_armor = ref.ref_eng_armor
    elif school == "dual_physical_energy":
        atk = 0.5 * (float(cfg.get("physical_attack", 0.0)) + float(cfg.get("energy_attack", 0.0)))
        pen = 0.5 * (float(cfg.get("physical_pen", 0.0)) + float(cfg.get("energy_pen", 0.0)))
        target_armor = 0.5 * (ref.ref_phys_armor + ref.ref_eng_armor)
    else:
        atk = float(cfg.get("physical_attack", 0.0))
        pen = float(cfg.get("physical_pen", 0.0))
        target_armor = ref.ref_phys_armor

    interval_s = max(0.10, float(cfg.get("fire_interval_ms", 850.0)) / 1000.0)
    raw_dps = atk / interval_s
    eff_arm = effective_armor_val(target_armor, pen_flat=pen)
    arm_mult = armor_multiplier_val(eff_arm)
    fire_range = float(cfg.get("fire_range", 480.0))
    proj_speed = float(cfg.get("proj_speed", 700.0))
    move_speed = float(cfg.get("move_speed", 165.0))
    p_hit = estimate_hit_probability(fire_range, proj_speed, ref.ref_move_speed)
    uptime = estimate_uptime(fire_range, move_speed, ref)
    return max(1e-6, raw_dps * arm_mult * p_hit * uptime)


def analytical_effective_hp(cfg: Mapping[str, Any], ref: ReferenceProfile = ReferenceProfile()) -> float:
    hp = max(1.0, float(cfg.get("hp", 3500.0)))
    p_arm = effective_armor_val(float(cfg.get("physical_armor", 150.0)), pen_flat=ref.ref_phys_pen)
    e_arm = effective_armor_val(float(cfg.get("energy_armor", 150.0)), pen_flat=ref.ref_eng_pen)
    mult_p = armor_multiplier_val(p_arm)
    mult_e = armor_multiplier_val(e_arm)
    blended_taken = ref.incoming_phys_share * mult_p + (1.0 - ref.incoming_phys_share) * mult_e
    return max(1.0, hp / max(0.20, blended_taken))


def analytical_b0(cfg: Mapping[str, Any], ref: ReferenceProfile = ReferenceProfile()) -> float:
    ref_cfg = {
        "hp": ref.ref_hp,
        "physical_attack": ref.ref_attack,
        "energy_attack": ref.ref_attack,
        "physical_armor": ref.ref_phys_armor,
        "energy_armor": ref.ref_eng_armor,
        "physical_pen": ref.ref_phys_pen,
        "energy_pen": ref.ref_eng_pen,
        "fire_interval_ms": ref.ref_fire_interval_ms,
        "move_speed": ref.ref_move_speed,
        "fire_range": ref.ref_fire_range,
        "proj_speed": ref.ref_proj_speed,
        "basic_school": "physical",
    }
    ref_dps = analytical_effective_dps(ref_cfg, ref)
    ref_ehp = analytical_effective_hp(ref_cfg, ref)
    eff_dps = analytical_effective_dps(cfg, ref)
    eff_ehp = analytical_effective_hp(cfg, ref)
    return 100.0 * math.sqrt((eff_dps * eff_ehp) / (ref_dps * ref_ehp))


FEATURE_NAMES_SIMPLE = (
    "log_eff_dps",
    "log_eff_ehp",
    "log_range_ratio",
    "log_speed_ratio",
    "log_proj_speed_ratio",
)

FEATURE_NAMES_INTERACTION = FEATURE_NAMES_SIMPLE + (
    "log_eff_dps_x_log_eff_ehp",
    "log_range_x_log_speed",
    "log_range_x_log_dps",
    "hp_armor_balance",
)


def extract_features(
    cfg: Mapping[str, Any],
    *,
    mode: str = "interaction",
    ref: ReferenceProfile = ReferenceProfile(),
) -> np.ndarray:
    """Extract purely attribute-based features (no tank ID or tank name)."""
    b0_ref_cfg = {
        "hp": ref.ref_hp,
        "physical_attack": ref.ref_attack,
        "energy_attack": ref.ref_attack,
        "physical_armor": ref.ref_phys_armor,
        "energy_armor": ref.ref_eng_armor,
        "physical_pen": ref.ref_phys_pen,
        "energy_pen": ref.ref_eng_pen,
        "fire_interval_ms": ref.ref_fire_interval_ms,
        "move_speed": ref.ref_move_speed,
        "fire_range": ref.ref_fire_range,
        "proj_speed": ref.ref_proj_speed,
        "basic_school": "physical",
    }
    ref_dps = analytical_effective_dps(b0_ref_cfg, ref)
    ref_ehp = analytical_effective_hp(b0_ref_cfg, ref)

    eff_dps = analytical_effective_dps(cfg, ref)
    eff_ehp = analytical_effective_hp(cfg, ref)

    l_dps = math.log(max(1e-6, eff_dps / ref_dps))
    l_ehp = math.log(max(1e-6, eff_ehp / ref_ehp))
    l_rng = math.log(max(0.2, float(cfg.get("fire_range", ref.ref_fire_range)) / ref.ref_fire_range))
    l_spd = math.log(max(0.2, float(cfg.get("move_speed", ref.ref_move_speed)) / ref.ref_move_speed))
    proj = float(cfg.get("proj_speed", ref.ref_proj_speed) or ref.ref_proj_speed)
    l_proj = math.log(max(0.2, proj / ref.ref_proj_speed))

    if mode == "simple":
        return np.array([l_dps, l_ehp, l_rng, l_spd, l_proj], dtype=np.float64)

    p_arm = float(cfg.get("physical_armor", 150.0))
    e_arm = float(cfg.get("energy_armor", 150.0))
    arm_balance = abs(p_arm - e_arm) / max(1.0, p_arm + e_arm)
    return np.array(
        [
            l_dps,
            l_ehp,
            l_rng,
            l_spd,
            l_proj,
            l_dps * l_ehp,
            l_rng * l_spd,
            l_rng * l_dps,
            arm_balance,
        ],
        dtype=np.float64,
    )


def split_by_config(
    records: Sequence[Mapping[str, Any]],
    *,
    seed: int = 42,
    val_frac: float = 0.15,
    test_frac: float = 0.15,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Split records strictly by unique `config_id` (zero config leakage across splits)."""
    by_cfg: dict[str, list[dict[str, Any]]] = {}
    for rec in records:
        cid = str(rec["config_id"])
        by_cfg.setdefault(cid, []).append(dict(rec))

    config_ids = sorted(by_cfg.keys())
    rng = np.random.default_rng(seed)
    rng.shuffle(config_ids)

    n = len(config_ids)
    n_test = max(1, int(round(n * test_frac))) if n >= 5 else 0
    n_val = max(1, int(round(n * val_frac))) if n >= 4 else 0
    n_train = max(1, n - n_test - n_val)

    train_ids = config_ids[:n_train]
    val_ids = config_ids[n_train : n_train + n_val]
    test_ids = config_ids[n_train + n_val :]

    train = [r for cid in train_ids for r in by_cfg[cid]]
    val = [r for cid in val_ids for r in by_cfg[cid]]
    test = [r for cid in test_ids for r in by_cfg[cid]]
    return train, val, test


def regression_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float]:
    err = y_pred - y_true
    rmse = float(np.sqrt(np.mean(err * err))) if len(y_true) else 0.0
    mae = float(np.mean(np.abs(err))) if len(y_true) else 0.0
    ss_res = float(np.sum(err * err))
    ss_tot = float(np.sum((y_true - np.mean(y_true)) ** 2)) if len(y_true) else 0.0
    r2 = 1.0 - (ss_res / ss_tot) if ss_tot > 1e-12 else 0.0
    return {"rmse": round(rmse, 4), "mae": round(mae, 4), "r2": round(r2, 4), "n": int(len(y_true))}


def fit_and_compare_b_models(
    records: Sequence[Mapping[str, Any]],
    *,
    seed: int = 42,
    alpha: float = 1.0,
) -> dict[str, Any]:
    """Compare Analytical B0, Simple Ridge Regression, and Interaction Ridge Regression."""
    from sklearn.linear_model import Ridge

    train, val, test = split_by_config(records, seed=seed)
    if not train:
        raise ValueError("Empty training set for B model fitting")

    def eval_set(rows: Sequence[Mapping[str, Any]], mode: str | None, model: Any) -> dict[str, float]:
        if not rows:
            return {"rmse": 0.0, "mae": 0.0, "r2": 0.0, "n": 0}
        y = np.array([float(r["b_target"]) for r in rows], dtype=np.float64)
        if mode is None:
            pred = np.array([analytical_b0(r["config"]) for r in rows], dtype=np.float64)
        else:
            X = np.vstack([extract_features(r["config"], mode=mode) for r in rows])
            pred = model.predict(X)
        return regression_metrics(y, pred)

    results: dict[str, Any] = {
        "split_sizes": {"train": len(train), "val": len(val), "test": len(test)},
        "models": {},
    }

    # 1. Analytical Baseline B0
    results["models"]["analytical_b0"] = {
        "train": eval_set(train, None, None),
        "val": eval_set(val, None, None),
        "test": eval_set(test, None, None),
    }

    # 2. Simple Ridge Regression & 3. Interaction Ridge Regression
    best_name = "analytical_b0"
    best_val_rmse = results["models"]["analytical_b0"]["val"]["rmse"] if val else results["models"]["analytical_b0"]["train"]["rmse"]

    for name, mode, feat_names in (
        ("simple_linear", "simple", FEATURE_NAMES_SIMPLE),
        ("interaction_linear", "interaction", FEATURE_NAMES_INTERACTION),
    ):
        X_tr = np.vstack([extract_features(r["config"], mode=mode) for r in train])
        y_tr = np.array([float(r["b_target"]) for r in train], dtype=np.float64)
        model = Ridge(alpha=alpha)
        model.fit(X_tr, y_tr)
        val_m = eval_set(val, mode, model)
        test_m = eval_set(test, mode, model)
        train_m = eval_set(train, mode, model)
        results["models"][name] = {
            "intercept": round(float(model.intercept_), 6),
            "coefficients": {fn: round(float(c), 6) for fn, c in zip(feat_names, model.coef_)},
            "train": train_m,
            "val": val_m,
            "test": test_m,
        }
        cmp_rmse = val_m["rmse"] if val else train_m["rmse"]
        # Prefer simpler model unless interaction improves RMSE meaningfully (>0.25 pts).
        if cmp_rmse + 0.25 < best_val_rmse:
            best_val_rmse = cmp_rmse
            best_name = name

    # Fallback check: if even best regression has poor test R2 (< 0.35) or high RMSE (> 20), mark analytical+sim fallback
    chosen = results["models"][best_name]
    test_r2 = (chosen["test"] if test else chosen["train"])["r2"]
    test_rmse = (chosen["test"] if test else chosen["train"])["rmse"]
    if best_name != "analytical_b0" and (test_r2 < 0.35 or test_rmse > 20.0):
        best_name = "analytical_b0_with_sim_fallback"

    results["selected_model"] = best_name
    return results


def predict_b(cfg: Mapping[str, Any], fitted_model: Mapping[str, Any] | None = None) -> float:
    """Predict B using the selected fitted model or analytical B0 fallback."""
    if not fitted_model or fitted_model.get("selected_model", "").startswith("analytical_b0"):
        return round(analytical_b0(cfg), 4)
    sel = fitted_model["selected_model"]
    spec = fitted_model["models"][sel]
    mode = "simple" if sel == "simple_linear" else "interaction"
    feat_names = FEATURE_NAMES_SIMPLE if mode == "simple" else FEATURE_NAMES_INTERACTION
    x = extract_features(cfg, mode=mode)
    coefs = np.array([float(spec["coefficients"][fn]) for fn in feat_names], dtype=np.float64)
    return round(float(spec["intercept"] + np.dot(coefs, x)), 4)


def local_sensitivity(
    cfg: Mapping[str, Any],
    fitted_model: Mapping[str, Any] | None = None,
    *,
    rel_eps: float = 0.05,
) -> dict[str, Any]:
    """Estimate local stat sensitivities (% change -> delta B) and trade-off equivalents."""
    base_b = predict_b(cfg, fitted_model)
    stats = (
        "hp",
        "physical_attack",
        "energy_attack",
        "physical_armor",
        "energy_armor",
        "physical_pen",
        "energy_pen",
        "fire_interval_ms",
        "move_speed",
        "fire_range",
    )
    sens: dict[str, float] = {}
    for key in stats:
        val = float(cfg.get(key, 0.0))
        if val <= 0.0:
            sens[key] = 0.0
            continue
        up = dict(cfg)
        up[key] = val * (1.0 + rel_eps)
        dn = dict(cfg)
        dn[key] = max(1.0, val * (1.0 - rel_eps))
        b_up = predict_b(up, fitted_model)
        b_dn = predict_b(dn, fitted_model)
        # Delta B per +10% stat change
        sens[key] = round((b_up - b_dn) / (2.0 * rel_eps) * 0.10, 4)

    hp_sens = sens.get("hp", 0.0)
    tradeoffs = {}
    if abs(hp_sens) > 1e-6:
        for k, v in sens.items():
            if k != "hp" and abs(v) > 1e-6:
                tradeoffs[f"{k}_10pct_equiv_hp_pct"] = round((v / hp_sens) * 10.0, 2)

    return {"base_b": base_b, "delta_b_per_plus10pct": sens, "hp_tradeoffs": tradeoffs}
