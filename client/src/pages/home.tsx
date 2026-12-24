
import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bug, Wrench, PieChart } from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { apiRequest } from "@/lib/queryClient";
import { normalizeTargetUrl } from "@/lib/target-url";
import { useToast } from "@/hooks/use-toast";
import Footer from "@/components/Footer";
import type { InsertScan } from "../../../shared";
import Header from "@/components/Header";

/**
 * Main Home component for the SecureScan application.
 * Handles the URL input and initiates the vulnerability scan.
 */
export default function Home() {
  const [input, setInput] = useState("");
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  /**
   * Mutation hook for initiating a vulnerability scan.
   * On success, navigates to the scan results page.
   * On error, displays a toast notification.
   */
  const scanMutation = useMutation({
    mutationFn: async (data: InsertScan) => {
      // Mutation to create a new scan session
      const res = await apiRequest("POST", "/api/scans", data);
      return res.json();
    },
    onSuccess: (scan) => {
      // Navigate to results page immediately
      setLocation(`/scan/${scan.id}`);
    },
    onError: (error) => {
      console.error("Scan mutation error:", error);
      toast({
        title: "Scan Failed",
        description: "Unable to start vulnerability scan. Please try again.",
        variant: "destructive",
      });
    },
    onSettled: () => {
      // Invalidate scans query to refresh the list
      queryClient.invalidateQueries({ queryKey: ["/api/scans"] });
    },
  });

  const handleSubmit = () => {
    const url = normalizeTargetUrl(input);
    if (!url) {
      toast({
        title: "Invalid URL",
        description: "Please enter a valid URL to scan.",
        variant: "destructive",
      });
      return;
    }

    scanMutation.mutate({ url });
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSubmit();
    }
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1
      }
    }
  };

  const itemVariants = {
    hidden: { y: 20, opacity: 0 },
    visible: {
      y: 0,
      opacity: 1,
      transition: {
        type: "spring",
        stiffness: 100
      }
    }
  };

  return (
    <div className="min-h-screen bg-black text-white relative overflow-x-hidden">
      {/* Header */}
      <Header />

      {/* Hero Section */}
      <main className="relative z-10 px-6 py-12">
        <motion.div
          className="max-w-4xl mx-auto text-center"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          <motion.h2 variants={itemVariants} className="text-5xl md:text-6xl font-bold mb-6 text-white">
            Secure Your Web{" "}
            <span className="text-green-400">Applications</span>
          </motion.h2>
          <motion.p variants={itemVariants} className="text-xl text-gray-300 mb-12">
            Automated Web Application Security Monitor
          </motion.p>

          {/* URL Input */}
          <motion.div variants={itemVariants} className="max-w-2xl mx-auto mb-12">
            <div className="flex gap-3">
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyPress={handleKeyPress}
                aria-label="URL to scan"
                placeholder="Enter a URL to scan for vulnerabilities..."
                className="flex-1 bg-gray-800/50 border-gray-700 text-white placeholder:text-gray-400 h-14 text-lg backdrop-blur-sm"
                disabled={scanMutation.isPending}
              />
              <Button
                onClick={handleSubmit}
                disabled={!input.trim() || scanMutation.isPending}
                aria-label="Start scan"
                className="bg-green-400 text-black hover:bg-green-300 h-14 px-8 font-semibold transition-all duration-200 hover:scale-105"
              >
                {scanMutation.isPending ? "Scanning..." : "→"}
              </Button>
            </div>
          </motion.div>

          {/* Feature Cards */}
          <motion.div variants={itemVariants} className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <Card className="bg-gray-900 border-gray-700 hover:bg-gray-800/70 transition-all duration-200 hover:scale-105">
              <CardContent className="p-8 text-center">
                <div className="p-4 bg-green-400/20 rounded-full w-fit mx-auto mb-4">
                  <Bug className="h-8 w-8 text-green-400" />
                </div>
                <h3 className="text-xl font-semibold mb-3 text-white">Vulnerability Detection</h3>
                <p className="text-white leading-relaxed">
                  Rule-based checks for SQL injection, XSS, CSRF, and information disclosure
                </p>
              </CardContent>
            </Card>

            <Card className="bg-gray-900 border-gray-700 hover:bg-gray-800/70 transition-all duration-200 hover:scale-105">
              <CardContent className="p-8 text-center">
                <div className="p-4 bg-green-400/20 rounded-full w-fit mx-auto mb-4">
                  <Wrench className="h-8 w-8 text-green-400" />
                </div>
                <h3 className="text-xl font-semibold mb-3 text-white">Remediation Guidance</h3>
                <p className="text-white leading-relaxed">
                  Step-by-step advice with code examples for every category
                </p>
              </CardContent>
            </Card>

            <Card className="bg-gray-900 border-gray-700 hover:bg-gray-800/70 transition-all duration-200 hover:scale-105">
              <CardContent className="p-8 text-center">
                <div className="p-4 bg-green-400/20 rounded-full w-fit mx-auto mb-4">
                  <PieChart className="h-8 w-8 text-green-400" />
                </div>
                <h3 className="text-xl font-semibold mb-3 text-white">Detailed Reports</h3>
                <p className="text-white leading-relaxed">
                  Export findings as PDF, Excel, or JSON
                </p>
              </CardContent>
            </Card>
          </motion.div>

          {/* Scan limits */}
          <motion.div variants={itemVariants} className="mt-12 p-6 bg-gray-800/50 rounded-lg border border-gray-700">
            <h3 className="text-lg font-semibold mb-4 text-center text-green-400">What a Scan Does</h3>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <p className="text-3xl font-bold text-white">15</p>
                <p className="text-sm text-gray-400">Pages at most</p>
              </div>
              <div>
                <p className="text-3xl font-bold text-green-400">5</p>
                <p className="text-sm text-gray-400">Parallel workers</p>
              </div>
              <div>
                <p className="text-3xl font-bold text-white">1</p>
                <p className="text-sm text-gray-400">Domain, never beyond</p>
              </div>
            </div>
            <p className="text-center text-sm text-gray-300 mt-4">
              Scans send real test payloads. Only scan sites you own or have permission to test.
            </p>
          </motion.div>
        </motion.div>
      </main>

      {/* Footer */}
      <Footer />
    </div>
  );
}
