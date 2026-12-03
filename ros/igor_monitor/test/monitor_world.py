"""A small world in the world.json format for the monitor tests (x right, y down):

y0  . . . . . . . .
y1  . . . . N . . .      N: no-go "the dock edge" (4, 1)
y2  . . . . . . . .
y3  . H H . . # . .      H: human "the walkway" (1..2, 3)   #: rack (5, 3)
y4  . . . . . . . .
"""

from __future__ import annotations

from igor_monitor.logic import MonitorWorld, monitor_world

WIDTH, HEIGHT = 8, 5


def doc() -> dict:
    return {
        'hashPayload': {
            'w': WIDTH,
            'h': HEIGHT,
            'blocked': [3 * WIDTH + 5],
            'zones': [
                ['zone-dock', 'no-go', [[4, 1]]],
                ['zone-walk', 'human', [[1, 3], [2, 3]]],
            ],
            'places': [['aisle-c', [[6, 0]]], ['charger-1', [[0, 0]]]],
            'chargers': [['charger-1', 0, 0]],
        },
        'grid': {'labels': {str(3 * WIDTH + 5): 'Rack C-east'}},
        'zones': [
            {'id': 'zone-dock', 'label': 'the dock edge'},
            {'id': 'zone-walk', 'label': 'the walkway'},
        ],
        'robots': [{'id': 'robot-1', 'cell': [0, 0]}],
    }


WORLD: MonitorWorld = monitor_world(doc())
