// Pictures of a few million numbers are worked out again and again. TypedArray.from walks them one iterator step at a time, which is many times slower.

/** A new array of this type out of another one: work(value, index) for each. */
export function spread(Type, source, work) {
  const made = new Type(source.length)
  for (let i = 0; i < made.length; i++) made[i] = work(source[i], i)
  return made
}

/** Puts the smallest `count` numbers of a list first, in any order, and returns the next one. Far quicker than sorting for one middle value. */
export function smallest(values, count) {
  let low = 0, high = values.length - 1
  while (low < high) {
    const pivot = values[low + high >> 1]
    let i = low, j = high
    while (i <= j) {
      while (values[i] < pivot) i++
      while (values[j] > pivot) j--
      if (i > j) break
      const held = values[i]
      values[i++] = values[j]
      values[j--] = held
    }
    if (count <= j) high = j
    else if (count >= i) low = i
    else break
  }
  return values[count]
}
