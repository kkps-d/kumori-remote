import { useState } from "react"
import { createRoot } from "react-dom/client"
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Disclosure,
  DisclosureGroup,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  Notice,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PopoverTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsList,
  Tab,
  TabPanel,
  ThemeProvider,
  ThemeToggle,
  TooltipProvider,
} from "@kumori/ui"
import { ConnectScreen } from "../../src/components/connect-screen"
import "../../src/index.css"

export function MotionFixture() {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [notice, setNotice] = useState(false)
  const [checked, setChecked] = useState(false)
  const [connections, setConnections] = useState(0)
  return (
    <ThemeProvider>
      <TooltipProvider>
        <main style={{ padding: "2rem", maxWidth: "50rem", margin: "auto" }}>
          <h1>Component motion</h1>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", marginBlock: "1rem" }}>
            <Button onClick={() => setDialogOpen(true)}>Open dialog</Button>
            <Popover>
              <PopoverTrigger render={<Button variant="secondary" />}>Open popover</PopoverTrigger>
              <PopoverContent>
                <PopoverTitle>Stream settings</PopoverTitle>
                <p>Choose settings for this stream.</p>
              </PopoverContent>
            </Popover>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="secondary" />}>
                Open menu
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuCheckboxItem
                  checked={checked}
                  onCheckedChange={setChecked}
                  closeOnClick={false}
                >
                  Show stats
                </DropdownMenuCheckboxItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ThemeToggle />
            <Button variant="quiet" onClick={() => setNotice(!notice)}>
              Toggle notice
            </Button>
          </div>
          {notice && <Notice role="status">Settings updated.</Notice>}
          <Select defaultValue="auto">
            <SelectTrigger aria-label="Resolution">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Automatic</SelectItem>
              <SelectItem value="1080">1080p</SelectItem>
            </SelectContent>
          </Select>
          <Tabs defaultValue="apps">
            <TabsList aria-label="Resources">
              <Tab value="apps">Apps</Tab>
              <Tab value="games">Games</Tab>
            </TabsList>
            <TabPanel value="apps">Your apps</TabPanel>
            <TabPanel value="games">Your games</TabPanel>
          </Tabs>
          <DisclosureGroup>
            <Disclosure value="details" title="Connection details">
              <p>Video and audio stream directly to this browser.</p>
            </Disclosure>
          </DisclosureGroup>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogContent>
              <DialogTitle>Stream settings</DialogTitle>
              <p>Adjust your connection.</p>
            </DialogContent>
          </Dialog>
          <p data-testid="connections">Connections: {connections}</p>
        </main>
        <ConnectScreen
          onConnect={() => setConnections((count) => count + 1)}
          initialAddress="192.168.1.20:8080"
        />
      </TooltipProvider>
    </ThemeProvider>
  )
}
createRoot(document.getElementById("root")!).render(<MotionFixture />)
