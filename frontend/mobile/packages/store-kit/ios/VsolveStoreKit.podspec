Pod::Spec.new do |s|
  s.name           = 'VsolveStoreKit'
  s.version        = '1.0.0'
  s.summary        = 'In-app purchases for the VSolveHub iPhone apps'
  s.description    = 'A thin bridge to StoreKit 2. Our server checks every transaction.'
  s.license        = 'UNLICENSED'
  s.author         = 'V SOLVE HUB PRIVATE LIMITED'
  s.homepage       = 'https://vsolvehub.com'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'StoreKit'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
