import Foundation
import Security

/// Keeps the player's own Google Maps key in this phone's keychain. It is never logged and never leaves the phone
/// except to Google.
enum KeyVault {
    private static let place: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "Earth Zoomies",
        kSecAttrAccount as String: "google-maps-key",
    ]

    static func load() -> String {
        var found: CFTypeRef?
        let query = place.merging([kSecReturnData as String: true]) { $1 }
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return "" }
        return String(decoding: data, as: UTF8.self)
    }

    static func save(_ key: String) -> Bool {
        guard key.range(of: "^[A-Za-z0-9_-]{20,120}$", options: .regularExpression) != nil else { return false }
        SecItemDelete(place as CFDictionary)
        let item = place.merging([
            kSecValueData as String: Data(key.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        ]) { $1 }
        return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
    }

    static func remove() -> Bool {
        let status = SecItemDelete(place as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}
