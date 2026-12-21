import SwiftUI
import UIKit
import ImageIO

/// Shared memory cache and request coalescing for repeated logos/posters.
private actor ProImageCache {
    static let shared = ProImageCache()
    private let images = NSCache<NSURL, UIImage>()
    private var pending: [URL: Task<UIImage?, Never>] = [:]
    private let session: URLSession

    init() {
        images.totalCostLimit = 48 * 1024 * 1024
        images.countLimit = 400
        let config = URLSessionConfiguration.default
        config.httpMaximumConnectionsPerHost = 4
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 25
        session = URLSession(configuration: config)
    }

    func image(_ url: URL) async -> UIImage? {
        if let cached = images.object(forKey: url as NSURL) { return cached }
        if let task = pending[url] { return await task.value }
        let session = session
        let task = Task.detached(priority: .utility) { () -> UIImage? in
            guard let (data, response) = try? await session.data(from: url),
                  let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
                  data.count <= 20 * 1024 * 1024,
                  let source = CGImageSourceCreateWithData(data as CFData, nil),
                  let thumb = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: 512,
                    kCGImageSourceShouldCacheImmediately: true
                  ] as CFDictionary) else { return nil }
            return UIImage(cgImage: thumb)
        }
        pending[url] = task
        let result = await task.value
        pending[url] = nil
        if let result {
            let size = Int(result.size.width * result.size.height * 4)
            images.setObject(result, forKey: url as NSURL, cost: size)
        }
        return result
    }
}

struct TVProCachedImage<Content: View>: View {
    let url: URL
    @ViewBuilder let content: (AsyncImagePhase) -> Content
    @State private var phase: AsyncImagePhase = .empty
    @State private var resolvedURL: URL?
    var body: some View {
        content(resolvedURL == url ? phase : .empty)
            .task(id: url) {
                phase = .empty
                resolvedURL = url
                let image = await ProImageCache.shared.image(url)
                guard !Task.isCancelled else { return }
                if let image { phase = .success(Image(uiImage: image)) }
                else { phase = .failure(URLError(.cannotDecodeContentData)) }
            }
    }
}
