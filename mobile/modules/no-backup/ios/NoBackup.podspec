# The app's own module (modules/no-backup): leaves a folder out of iCloud and
# computer backups. Linked by Expo's autolinking from modules/.
Pod::Spec.new do |s|
  s.name           = 'NoBackup'
  s.version        = '1.0.0'
  s.summary        = 'Leaves a folder out of iCloud and computer backups'
  s.description    = 'Sets NSURLIsExcludedFromBackupKey on a folder the app names'
  s.license        = 'UNLICENSED'
  s.author         = 'PedsHub'
  s.homepage       = 'https://app.pedshub.com'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }

  s.source_files = "**/*.{h,m,swift}"
end
