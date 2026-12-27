"""The rivers that bake.py knows. Metres east and north of the origin, read off the laser scan.
Bridges: a and b are the middles of their two ends at the quays, wide is across the whole deck. Clearances,
truss types, widths and bridge houses: chicagoloopbridges.com, one page for each bridge."""
PLACES = {
  'chicago': {
    'origin': (41.8882, -87.626),
    'area': (-1150, -340, 2300, 690),
    'water': 175.86,
    # Above this height, by easting, is a railway and not a street.
    'ceiling': ([-1150, -560, -559, 170, 190, 1150], [186.6, 186.6, 189.5, 189.5, 194.5, 194.5]),
    # The middle of the river, for its boats.
    'course': [(-985, -60), (-905, -120), (-850, -110), (-770, -80), (-660, -77), (-538, -76), (-415, -79), (-292, -80), (-165, -76), (-110, -62), (-68, -36), (-20, 18), (50, 66), (136, 76), (260, 62), (450, 43), (600, 20), (760, 16), (900, 18), (980, 24)],
    # Broad steps from a quay up to the street: west, east, foot, head.
    'steps': [-513, -442, -121, -134.7],
    # A street is higher than this, a quay lower than four metres above it.
    'upper': 179.5,
    'reach': 64,
    'corridor': [(-1105, -279), (-1105, 100), (-700, 60), (-300, 60), (-100, 90), (60, 180), (1006, 170), (1006, -90), (60, -30), (0, -135), (-200, -168), (-780, -168), (-900, -279)],
    # The upper streets: outlines of everything that is built above the quays.
    'streets': [
      # South: Upper Wacker Drive from Lake Street to Lake Shore Drive.
      [(-925, -262), (-912, -237), (-801, -142), (-793, -137), (-781, -122), (-776, -134.7), (-672, -134.7), (-672, -118), (-649, -118), (-649, -134.7), (-552, -134.7), (-552, -117), (-524, -117), (-524, -134.7),
        (-427.5, -134.7), (-427.5, -117), (-403.5, -117), (-403.5, -134.7), (-306, -134.7), (-306, -117), (-279, -117), (-279, -134.7), (-183, -134.7), (-183, -117), (-148, -117), (-148, -133), (-104, -133), (-92, -118), (-80, -102),
        (-65, -80), (-62, -76), (-36, -62), (-20, -47), (0, -33), (20, -11.5), (40, 4), (60, 13.5), (80, 20), (100, 25), (116, 27.5), (116, 41), (147, 37), (153, 13), (200, 18), (250, 15), (263, 1), (285, 2), (293, 10), (320, 6.5), (345, 0), (380, -14),
        (428, -20), (428, 9), (463, 5), (463, -26), (480, -28), (540, -32), (600, -35), (700, -46), (800, -47), (960, -54), (968, -14), (1008, -14), (1008, -120), (100, -120), (0, -230), (-880, -230), (-900, -262)],
      # North: Wacker's counterparts, one block after another.
      [(-1040, -31), (-918, -31), (-918, -27), (-866, -27), (-864, -45), (-845, -37), (-838, -32.5), (-672, -33), (-672, -37), (-649, -37), (-649, 90), (-1040, 90)],
      [(-552, -36), (-524, -36), (-524, 60), (-552, 60)],
      [(-427, -42), (-404, -42), (-404, -16), (-306, -16), (-306, -44), (-279, -44), (-279, -29), (-183, -28), (-149, -28), (-100, 2.5), (-98, 2), (-76, 15), (-60, 30), (-40, 57), (-16, 84), (8, 108), (28, 123), (60, 128), (72, 150),
        (95, 151), (112, 131), (127, 112), (155, 108), (167, 129), (185, 150), (225, 150), (235, 124), (300, 126), (380, 124), (436, 100), (439, 81), (474, 76), (478, 100), (520, 150), (520, 260), (-427, 260)],
    ],
    # Quays are level, up to this height. Only here do ramps and flights of steps lead up from them.
    'level': 179.4,
    'slopes': [[(-1140, -340), (-930, -340), (-930, -60), (-560, -34), (-280, -40), (-100, 0), (100, 128), (440, 78), (1150, 60), (1150, 350), (-1140, 350)]],
    # How far the lower street reaches in under the upper one, in metres.
    'lower_street': 15,
    # Where the wall under the street is an open arcade: Wacker's stone arches, and further east plain columns.
    'arcades': [[(-930, -262), (-930, -236), (-805, -128), (-790, -100), (-40, -90), (-40, -50), (125, 48), (140, 20), (60, -60), (-40, -150), (-900, -262)], [(150, 60), (975, 10), (975, -90), (150, -40)]],
    'bridges': {
      'franklin': {'a': (-855, -42), 'b': (-789, -128), 'wide': 19, 'type': 'pony', 'houses': ['nw', 'se'], 'under': 5.5, 'trunnion': 76.8, 'clear': 67},
      'wells': {'a': (-660.5, -37), 'b': (-660.5, -118), 'wide': 22, 'type': 'double', 'houses': ['nw', 'se'], 'under': 4.9, 'trunnion': 81.7, 'clear': 70.4},
      'lasalle': {'a': (-538, -37), 'b': (-538, -117), 'wide': 26.2, 'type': 'pony', 'houses': ['nw', 'ne', 'sw', 'se'], 'under': 5.8, 'trunnion': 73.8, 'clear': 67},
      'clark': {'a': (-415.5, -43), 'b': (-415.5, -117), 'wide': 22, 'type': 'pony', 'houses': ['nw', 'se'], 'under': 6.1, 'trunnion': 74.7, 'clear': 65.5},
      'dearborn': {'a': (-292.5, -45), 'b': (-292.5, -117), 'wide': 26.2, 'type': 'rail', 'houses': ['se'], 'under': 6.4, 'trunnion': 71.6, 'clear': 61},
      'state': {'a': (-165.5, -29), 'b': (-165.5, -117), 'wide': 33, 'type': 'rail', 'houses': ['ne', 'sw'], 'under': 6.7, 'trunnion': 74.7, 'clear': 64},
      'wabash': {'a': (-88, -2), 'b': (-49.5, -71), 'wide': 27.4, 'type': 'rail', 'houses': ['nw', 'sw'], 'under': 6.7, 'trunnion': 82, 'clear': 70.7},
      'michigan': {'a': (141, 110), 'b': (131, 40), 'wide': 28, 'type': 'deck', 'houses': ['nw', 'ne', 'sw', 'se'], 'under': 5.2, 'trunnion': 78, 'clear': 67},
      'columbus': {'a': (456.5, 78), 'b': (445, 8), 'wide': 33.8, 'type': 'box', 'houses': ['se'], 'under': 6.4, 'trunnion': 90, 'clear': 67},
      'lakeshore': {'a': (988, 62), 'b': (988, -14), 'wide': 33, 'type': 'deck', 'houses': ['nw', 'ne', 'sw', 'se'], 'under': 7.6, 'trunnion': 80.5, 'clear': 67},
      'lake': {'a': (-1022, -271), 'b': (-932, -271), 'wide': 21, 'type': 'double', 'houses': ['nw', 'ne'], 'under': 4.9, 'trunnion': 74.7, 'clear': 63.7},
    },
  },
}
