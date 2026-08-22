import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar"
import { AppSidebar } from "@/components/layout/app-sidebar"

/**
 * 앱 셸.
 *
 * 건너뛰기 링크가 있는 이유: 사이드바에 다섯 개의 링크가 있어, 키보드나 스크린리더로
 * 페이지에 들어올 때마다 그 다섯 개를 지나야 본문에 닿는다. 화면마다 반복된다.
 * 시각적으로는 숨어 있다가 포커스를 받으면 나타난다.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <a
        href="#main-content"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:absolute focus:left-4 focus:top-4"
      >
        본문으로 건너뛰기
      </a>
      <AppSidebar />
      <SidebarInset>
        <main id="main-content" className="flex flex-1 flex-col">
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
