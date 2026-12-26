import Capacitor
import PDFKit

/// Fetches a PDF from its own address and draws part of one page as a picture. Resorts that
/// only publish their piste map this way often don't let web pages read it, but an app may.
@objc(PdfPagePlugin)
class PdfPagePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PdfPagePlugin"
    let jsName = "PdfPage"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "draw", returnType: CAPPluginReturnPromise)]

    @objc func draw(_ call: CAPPluginCall) {
        guard let url = call.getString("url").flatMap(URL.init(string:)), url.scheme == "https",
              let number = call.getInt("number"), let width = call.getDouble("width"), let height = call.getDouble("height"),
              let scale = call.getDouble("scale") else { return call.reject("bad request") }
        let part = CGRect(x: call.getDouble("left") ?? 0, y: call.getDouble("top") ?? 0, width: width, height: height)
        URLSession.shared.dataTask(with: url) { data, response, _ in
            guard let data, (response as? HTTPURLResponse)?.statusCode == 200,
                  let document = PDFDocument(data: data),
                  let picture = Self.picture(of: document, number, part, scale) else { return call.reject("failed") }
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("page.jpg")
            do { try picture.write(to: file) } catch { return call.reject("failed") }
            call.resolve(["path": file.absoluteString])
        }.resume()
    }

    /// `part` is in the page's points, from its top left.
    private static func picture(of document: PDFDocument, _ number: Int, _ part: CGRect, _ scale: Double) -> Data? {
        guard let page = document.page(at: number - 1) else { return nil }
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = true
        format.preferredRange = .standard
        let bounds = page.bounds(for: .mediaBox)
        return UIGraphicsImageRenderer(size: part.size, format: format).jpegData(withCompressionQuality: 0.85) { drawing in
            let context = drawing.cgContext
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: part.size))
            // A PDF counts up from the foot of the page.
            context.translateBy(x: -part.minX, y: bounds.height - part.minY)
            context.scaleBy(x: 1, y: -1)
            page.draw(with: .mediaBox, to: context)
        }
    }
}
