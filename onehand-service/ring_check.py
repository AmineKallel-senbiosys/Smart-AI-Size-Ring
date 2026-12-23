"""Ring check: is the customer wearing a ring? (live camera check, before the photo)

The band detector comes from the "Ring detector script" prototype (band_score / read_finger, unchanged):
for every finger it looks for a strip of contrasting colour bounded on both sides by similar skin.
A score of RING_SCORE (default 10; the prototype used 14) or more on a finger = a ring band is visible on that finger.
The worker calls ring_check(image, landmarks) on every live inspection; the app asks for two checks in a row
before it shows the alert. Switch off with RING_DETECT=off, tune with RING_SCORE (default 10).
"""
import os
import sys
from dataclasses import dataclass
import cv2
import numpy as np

@dataclass(frozen=True)
class Finger:
    name: str
    joints: tuple[int, ...]
    half_width: float


FINGERS = (
    Finger("Thumb", (2, 3, 4), 0.088),
    Finger("Index", (5, 6, 7, 8), 0.077),
    Finger("Middle", (9, 10, 11, 12), 0.080),
    Finger("Ring finger", (13, 14, 15, 16), 0.072),
    Finger("Little finger", (17, 18, 19, 20), 0.062),
)


@dataclass
class FingerReading:
    name: str
    score: float
    band: np.ndarray


RING_SCORE = float(os.environ.get('RING_SCORE', '10'))
ENABLED = os.environ.get('RING_DETECT', 'on').strip().lower() not in ('off', '0', 'false', 'no')
KEYS = {'Thumb': 'thumb', 'Index': 'index', 'Middle': 'middle', 'Ring finger': 'ring', 'Little finger': 'little'}


def band_score(strip: np.ndarray) -> tuple[float, float]:
    """Find a strip of contrasting color bounded on both sides by similar skin."""
    best_score = 0.0
    best_row = 32.0
    # The rows follow the finger; the columns cross it.
    sums = np.concatenate(
        [np.zeros_like(strip[:1]), np.cumsum(strip, axis=0)], axis=0
    )
    for width in (3, 5, 8, 12, 17, 23):
        centers = np.arange(7, 49)
        starts = centers - width // 2
        stops = starts + width
        valid = (starts >= 5) & (stops <= 55)
        centers, starts, stops = centers[valid], starts[valid], stops[valid]

        band = (sums[stops] - sums[starts]) / width
        before = (sums[starts] - sums[starts - 5]) / 5
        after = (sums[stops + 5] - sums[stops]) / 5

        difference_before = band - before
        difference_after = band - after
        contrast = np.minimum(
            np.linalg.norm(difference_before, axis=2),
            np.linalg.norm(difference_after, axis=2),
        )
        # A crease or glint confined to a few columns should carry little weight.
        same_direction = np.sum(difference_before * difference_after, axis=2) > 0
        skin_change = np.linalg.norm(before - after, axis=2)
        column_scores = np.where(
            same_direction, np.maximum(contrast - 0.65 * skin_change, 0), 0
        )
        # A round band can curve slightly across the finger. Allow nearby
        # edge positions while still requiring contrast across the strip.
        aligned = cv2.dilate(column_scores, np.ones((5, 1), np.uint8))
        scores = np.percentile(aligned, 35, axis=1)
        index = int(np.argmax(scores))
        if scores[index] > best_score:
            best_score = float(scores[index])
            best_row = float(centers[index])
    return best_score, best_row / 63


def read_finger(
    image_lab: np.ndarray,
    points: np.ndarray,
    finger: Finger,
    palm_width: float,
) -> FingerReading:
    base, joint = points[list(finger.joints[:2])]
    axis = joint - base
    normal = np.array([-axis[1], axis[0]]) / np.linalg.norm(axis)
    half_width = palm_width * finger.half_width
    across = np.linspace(-half_width, half_width, 17, dtype=np.float32)
    along = np.linspace(-0.08, 1, 64, dtype=np.float32)
    grid = base + along[:, None, None] * axis + across[None, :, None] * normal
    strip = cv2.remap(
        image_lab,
        grid[:, :, 0].astype(np.float32),
        grid[:, :, 1].astype(np.float32),
        cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_REPLICATE,
    )
    score, position = band_score(strip.astype(np.float32))
    center = base + (-0.08 + 1.08 * position) * axis
    return FingerReading(finger.name, score, np.array([
        center - normal * half_width,
        center + normal * half_width,
    ]))


def ring_check(image, lm):
    """{'ringFingers': [...], 'ringMax': score} for one BGR frame and its 21 hand landmarks (pixels). Never raises."""
    if not ENABLED:
        return {}
    try:
        h, w = image.shape[:2]
        k = min(1.0, 1100 / max(h, w))
        small = cv2.resize(image, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else image
        points = np.asarray(lm, dtype=np.float64) * k
        palm_width = float(np.linalg.norm(points[5] - points[17]))
        if palm_width < 60:
            return {}   # hand too small in the picture to see a band
        lab = cv2.cvtColor(small, cv2.COLOR_BGR2Lab)
        readings = [read_finger(lab, points, finger, palm_width) for finger in FINGERS]
        hits = [KEYS[r.name] for r in readings if r.score >= RING_SCORE]
        return {'ringFingers': hits, 'ringMax': round(max(r.score for r in readings), 1),
                'ringScores': {KEYS[r.name]: round(r.score, 1) for r in readings}}
    except Exception as error:  # noqa: BLE001
        print(f'[ring_check] skipped: {error!r}', file=sys.stderr, flush=True)
        return {}
