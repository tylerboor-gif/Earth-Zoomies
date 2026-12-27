// Buildings of the map that the plan draws itself. at: metres from the origin of the plan. roof: metres above the street, for walking on.
// tall: only the part of the building that is at least this high is replaced, and the rest stays as the map has it.
export const REPLACED = {
  chicago: [
    { name: 'Marina City, east tower', at: [-206, 1], reach: 13, roof: 160 },
    { name: 'Marina City, west tower', at: [-260, -27], reach: 13, roof: 160 },
    { name: 'Smith & Wollensky', at: [-210, -28], reach: 8, roof: 5 },
    { name: 'House of Blues', at: [-258, 7], reach: 12, roof: 14 },
    { name: 'Hotel Chicago', at: [-236, 50], reach: 14, roof: 38 },
    { name: 'Wrigley Building, clock tower', at: [97.8, 144.6], reach: 4, tall: 120 },
    { name: 'Wrigley Building, south block', at: [90.7, 139.9], reach: 3, tall: 1 },
    { name: 'Tribune Tower', at: [191, 243], reach: 8, tall: 135 },
    { name: '35 East Wacker', at: [-68, -186], reach: 14, roof: 89 },
    { name: 'Aqua', at: [485, -187], reach: 16, tall: 200 },
    { name: 'St. Regis', at: [685, -103], reach: 9, tall: 300 },
    { name: 'St. Regis', at: [712, -106], reach: 9, tall: 200 },
    { name: 'St. Regis', at: [738, -110], reach: 9, tall: 150 },
    { name: 'Reid Murdoch Building', at: [-476, -8], reach: 22, roof: 36 },
    { name: '150 North Riverside', at: [-1034, -324], reach: 14, roof: 224 },
    { name: 'Apple Store', at: [206, 137], reach: 8, roof: 6 },
  ],
}
