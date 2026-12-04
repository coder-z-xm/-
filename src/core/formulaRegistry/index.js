import core from './core.js'
import algebra from './algebra.js'
import trigonometry from './trigonometry.js'
import geometry from './geometry.js'
import polar from './polar.js'
import calculus from './calculus.js'
import waves from './waves.js'
import quadrics from './quadrics.js'
import solids from './solids.js'
import saddles from './saddles.js'

// Additional categories import here. Each category exports an array of definitions.
export const formulaRegistry = [...core, ...algebra, ...trigonometry, ...geometry, ...polar, ...calculus, ...waves, ...quadrics, ...solids, ...saddles]

export function findRegisteredFormula(id) {
	return formulaRegistry.find(formula => formula.id === id) || null
}
