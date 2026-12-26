// Draws a resort's official map from its PDF, as the iPhone app does: swift scripts/official-page.swift <resort id>
// Reads private/official-map.pdf and `page` in official-map.json, and writes private/official-map.jpg.
import Foundation
import PDFKit

let folder = "resorts/\(CommandLine.arguments[1])/"
let map = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: folder + "official-map.json"))) as! [String: Any]
let part = (map["page"] as! [String: Any]).mapValues { ($0 as! NSNumber).doubleValue }
let document = PDFDocument(url: URL(fileURLWithPath: folder + "private/official-map.pdf"))!
let page = document.page(at: Int(part["number"]!) - 1)!
let (width, height, scale) = (part["width"]!, part["height"]!, part["scale"]!)
let context = CGContext(data: nil, width: Int(width * scale), height: Int(height * scale), bitsPerComponent: 8, bytesPerRow: 0,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
context.setFillColor(.white)
context.fill(CGRect(x: 0, y: 0, width: width * scale, height: height * scale))
context.scaleBy(x: scale, y: scale)
context.translateBy(x: -part["left"]!, y: part["top"]! + height - page.bounds(for: .mediaBox).height)
page.draw(with: .mediaBox, to: context)
let out = CGImageDestinationCreateWithURL(URL(fileURLWithPath: folder + "private/official-map.jpg") as CFURL, "public.jpeg" as CFString, 1, nil)!
CGImageDestinationAddImage(out, context.makeImage()!, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
CGImageDestinationFinalize(out)
