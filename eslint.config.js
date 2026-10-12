import { configPkg } from '@adonisjs/eslint-config'
export default configPkg({
  ignores: [
    'coverage',
    // Fork of FPScanner, kept close to upstream to ease the syncs (see src/fpscanner/README.md)
    'src/fpscanner/detections/**',
    'src/fpscanner/types.ts',
    'src/fpscanner/utils.ts',
    'src/fpscanner/fingerprint_id.ts',
    'client/fpscanner/signals/**',
  ],
})
