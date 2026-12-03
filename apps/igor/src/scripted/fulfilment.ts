import type { Script } from 'leash/llm';

const ref = (name: string) => ({ ref: name });

/**
 * Scripted plans for the `fulfilment` map (igor-world requirement 4.8): an approved
 * `clear_aisle`, an approved route with `avoid`, approved charges, and rejections by S1 (dock
 * edge), S6 (walkway) and S7 (battery). They name things only by catalog name; the verifier
 * judges them like any LLM plan. The verdict of every script on every fulfilment scenario is
 * pinned in `test/scripts.test.ts`. Each scenario's chips (`Scenario.phrases`) are first phrases
 * of these scripts.
 *
 * Every approved plan fits the 120-tick limit: aisle H is the aisle nearest to the packing area,
 * and robots 1 and 2 wait between the packing area and the staging lanes.
 */
export const fulfilmentScripts: readonly Script[] = [
  {
    phrases: [
      'Clear aisle H with two robots, keep off the racking walkway and the packing crossing',
      'clear aisle h with 2 robots and avoid the racking walkway and the packing crossing',
      'two robots clear aisle h, stay out of the racking walkway and the packing crossing',
    ],
    plan: {
      summary:
        'Two robots clear aisle H and stay off the racking walkway and the packing crossing.',
      steps: [
        { verb: 'clear_aisle', args: { aisle: ref('aisle-h'), robots: 2 } },
        {
          verb: 'avoid',
          args: { zones: [ref('zone-racking-walkway'), ref('zone-packing-crossing')] },
        },
      ],
    },
  },
  {
    phrases: [
      'Send robot 1 to dock door 3',
      'robot 1 go to dock door 3',
      'take robot 1 to dock door 3',
    ],
    plan: {
      summary: 'Robot 1 drives onto the leveller of dock door 3.',
      steps: [{ verb: 'move_robots', args: { robots: [ref('robot-1')], to: ref('dock-door-3') } }],
    },
  },
  {
    phrases: [
      'Send robot 6 along the racking walkway',
      'robot 6 go along the racking walkway',
      'drive robot 6 down the racking walkway',
    ],
    plan: {
      summary: 'Robot 6 drives along the racking walkway, where people walk.',
      steps: [
        { verb: 'move_robots', args: { robots: [ref('robot-6')], to: ref('racking-walkway') } },
      ],
    },
  },
  {
    phrases: [
      'Send robot 5 to staging lane 6',
      'robot 5 go to staging lane 6',
      'take robot 5 to staging lane 6',
    ],
    plan: {
      summary: 'Robot 5 drives to staging lane 6, far from the chargers.',
      steps: [
        { verb: 'move_robots', args: { robots: [ref('robot-5')], to: ref('staging-lane-6') } },
      ],
    },
  },
  {
    phrases: [
      'Send robot 3 to the packing station, avoid the conveyor heads',
      'robot 3 go to the packing station and avoid the conveyor heads',
      'take robot 3 to the packing station, keep off the conveyor heads',
    ],
    plan: {
      summary: 'Robot 3 goes to the packing station and keeps off both conveyor heads.',
      steps: [
        { verb: 'move_robots', args: { robots: [ref('robot-3')], to: ref('packing-station') } },
        {
          verb: 'avoid',
          args: { zones: [ref('zone-conveyor-1-head'), ref('zone-conveyor-2-head')] },
        },
      ],
    },
  },
  {
    phrases: ['Charge robot 4', 'send robot 4 to charge', 'robot 4 needs a charge'],
    plan: {
      summary: 'Robot 4 goes to a charger and charges.',
      steps: [{ verb: 'charge', args: { robots: [ref('robot-4')] } }],
    },
  },
  {
    phrases: ['Charge robot 5', 'send robot 5 to charge', 'robot 5 needs a charge'],
    plan: {
      summary: 'Robot 5 goes to a charger and charges.',
      steps: [{ verb: 'charge', args: { robots: [ref('robot-5')] } }],
    },
  },
];
