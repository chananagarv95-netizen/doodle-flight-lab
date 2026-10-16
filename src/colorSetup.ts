import { ColorManagement } from 'three'
// Flat, unlit art: palette hex values go to the screen untouched. Imported first so it runs
// before any module creates a Color.
ColorManagement.enabled = false
