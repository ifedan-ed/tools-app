# The rich text module (modules/rich-text) on the iPhone: a paragraph of rich
# text with pictures (formulas) in its lines, in a UITextView. Linked by
# Expo's autolinking from the app's modules/ folder.
Pod::Spec.new do |s|
  s.name           = 'RichText'
  s.version        = '0.1.0'
  s.summary        = 'Selectable rich text with inline pictures, for React Native'
  s.description    = 'A paragraph of rich text with inline pictures (formulas): selectable and copyable as text, with links, read by VoiceOver.'
  s.license        = 'UNLICENSED'
  s.author         = 'Danvics'
  s.homepage       = 'https://github.com/ifedan-ed'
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
